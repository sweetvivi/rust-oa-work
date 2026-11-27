#!/usr/bin/env python3
"""
rust_oa 部署流水线（本地构建 → 传输 → NAS 上线）

设计原则
--------
- 镜像只在**有源码**的机器上构建，NAS 只负责 load + compose up；NAS 上没有源码也能升级。
- 配置全部来自 deploy/deploy.env（或同名环境变量），脚本本身不含任何凭据。
- 每次部署打时间戳 tag，`rust_oa:latest` 始终指向最后一次成功的版本；
  `rollback` 回退到上一个 tag，不需要重新构建。
- 数据库迁移由 oa-server 启动时自动执行，部署脚本不做任何 SQL 操作。

用法
----
    python deploy/deploy.py                  # 构建并部署（默认）
    python deploy/deploy.py --remote-build   # 本机没有 Docker 时，把源码打包到 NAS 上构建
    python deploy/deploy.py --skip-build     # 直接复用 rust_oa:latest 重启容器
    python deploy/deploy.py status           # 看容器状态 + 健康检查
    python deploy/deploy.py logs             # 跟 100 行日志
    python deploy/deploy.py rollback         # 回退到上一个镜像 tag

前置
----
- deploy/deploy.env 里填好 DEPLOY_HOST / DEPLOY_USER / DEPLOY_PASS（已 .gitignore）
- 本机 Docker Desktop 已启动（--remote-build 时不需要）
- NAS 用户已加入 docker 组（无需 sudo）
"""

from __future__ import annotations

import argparse
import gzip
import io
import os
import posixpath
import re
import shlex
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path

try:
    import paramiko
except ImportError:  # pragma: no cover
    print("缺少依赖 paramiko：pip install paramiko", file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent          # 仓库根
DEPLOY_DIR = ROOT / "deploy"
CONFIG_FILE = DEPLOY_DIR / "deploy.env"
COMPOSE_FILE = DEPLOY_DIR / "docker-compose.yml"

DEFAULTS = {
    "DEPLOY_HOST": "",
    "DEPLOY_USER": "szking",
    "DEPLOY_PASS": "",
    "DEPLOY_KEY": "",            # 可选：改用私钥文件，填了就忽略 DEPLOY_PASS
    "DEPLOY_PORT": "22",
    "APP_NAME": "rust_oa",
    "APP_DIR": "/vol1/docker/apps/rust_oa",
    "APP_PORT": "12323",
    "KEEP_IMAGES": "3",
    "BUILD_CONTEXT": ".",
}

# 上传/下载时这些目录不进包
TAR_EXCLUDES = [
    ".git", "target", "web/node_modules", "web/dist", "data",
    "__pycache__", ".workbuddy", "deploy/*.tar", "deploy/*.tar.gz",
]

IMAGE_LATEST = "rust_oa:latest"


# ────────────────────────── 配置 ──────────────────────────
def load_config() -> dict:
    cfg = dict(DEFAULTS)
    if CONFIG_FILE.exists():
        for raw in CONFIG_FILE.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"').strip("'")
    for k in list(cfg):  # 环境变量优先，便于 CI 注入
        if os.environ.get(k):
            cfg[k] = os.environ[k]
    missing = [k for k in ("DEPLOY_HOST",) if not cfg.get(k)]
    if missing:
        sys.exit(f"配置缺失：{', '.join(missing)}，请检查 {CONFIG_FILE}")
    if not cfg["DEPLOY_PASS"] and not cfg["DEPLOY_KEY"]:
        sys.exit("DEPLOY_PASS 和 DEPLOY_KEY 至少要填一个")
    return cfg


def load_app_env() -> dict:
    """读仓库根 .env 里的运行期密钥，保证 NAS 与本地用同一套 JWT/AES。"""
    wanted = {
        "OA_JWT_SECRET", "OA_AES_KEY_B64",
        "OA_BOOTSTRAP_ADMIN_USER", "OA_BOOTSTRAP_ADMIN_PASSWORD",
    }
    out = {}
    env_file = ROOT / ".env"
    if not env_file.exists():
        print("⚠ 未找到仓库根 .env，将使用 compose 内置的默认密钥（新环境可接受）")
        return out
    for raw in env_file.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() in wanted:
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


# ────────────────────────── 日志 ──────────────────────────
STEP = 0
TOTAL = 8


def log(msg: str) -> None:
    print(msg, flush=True)


def step(msg: str) -> None:
    global STEP
    STEP += 1
    print(f"\n[{STEP}/{TOTAL}] {msg}", flush=True)


def ok(msg: str = "") -> None:
    print(f"    ✓ {msg}" if msg else "    ✓", flush=True)


def warn(msg: str) -> None:
    print(f"    ! {msg}", flush=True)


def die(msg: str) -> None:
    print(f"\n✗ {msg}", file=sys.stderr, flush=True)
    sys.exit(1)


# ────────────────────────── 远程 ──────────────────────────
class Remote:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.client: paramiko.SSHClient | None = None
        self.sftp = None

    def connect(self) -> None:
        c = paramiko.SSHClient()
        c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        kwargs = dict(
            hostname=self.cfg["DEPLOY_HOST"],
            port=int(self.cfg["DEPLOY_PORT"]),
            username=self.cfg["DEPLOY_USER"],
            timeout=20,
            banner_timeout=30,
            auth_timeout=30,
        )
        if self.cfg["DEPLOY_KEY"]:
            kwargs.update(key_filename=os.path.expanduser(self.cfg["DEPLOY_KEY"]),
                          passphrase=self.cfg["DEPLOY_PASS"] or None,
                          look_for_keys=False, allow_agent=False)
        else:
            kwargs.update(password=self.cfg["DEPLOY_PASS"],
                          look_for_keys=False, allow_agent=False)
        c.connect(**kwargs)
        self.client = c
        self.sftp = c.open_sftp()

    def close(self) -> None:
        try:
            if self.sftp:
                self.sftp.close()
            if self.client:
                self.client.close()
        except Exception:
            pass

    def run(self, cmd: str, check: bool = True, quiet: bool = False) -> tuple[int, str]:
        assert self.client
        chan = self.client.get_transport().open_session()
        chan.settimeout(300)
        chan.exec_command(cmd)
        chunks = []
        while True:
            if chan.recv_ready():
                chunks.append(chan.recv(65536))
            elif chan.recv_stderr_ready():
                chunks.append(chan.recv_stderr(65536))
            elif chan.exit_status_ready():
                break
            else:
                time.sleep(0.05)
        while chan.recv_ready():
            chunks.append(chan.recv(65536))
        while chan.recv_stderr_ready():
            chunks.append(chan.recv_stderr(65536))
        rc = chan.recv_exit_status()
        out = b"".join(chunks).decode("utf-8", "replace").strip()
        if not quiet and out:
            for line in out.splitlines()[-40:]:
                print("    | " + line, flush=True)
        if check and rc != 0:
            die(f"远程命令失败 (rc={rc})：{cmd}")
        return rc, out

    def put(self, local: Path, remote_path: str) -> None:
        assert self.sftp
        size = local.stat().st_size
        done = [0]
        last = [0.0]

        def cb(sent: int, total: int) -> None:
            now = time.time()
            if now - last[0] > 0.4 or sent == total:
                last[0] = now
                pct = sent * 100 // max(total, 1)
                print(f"\r    上传 {sent/1048576:.1f}/{total/1048576:.1f} MB ({pct}%)",
                      end="", flush=True)

        self.sftp.put(str(local), remote_path, callback=cb)
        print(flush=True)
        ok(f"{remote_path}  ({size/1048576:.1f} MB)")

    def put_text(self, text: str, remote_path: str, mode: int = 0o644) -> None:
        assert self.sftp
        with self.sftp.file(remote_path, "w") as f:
            f.write(text)
        self.sftp.chmod(remote_path, mode)


# ────────────────────────── 构建 ──────────────────────────
def local_docker_ok() -> bool:
    try:
        r = subprocess.run(["docker", "info", "--format", "{{.ServerVersion}}"],
                           capture_output=True, text=True, timeout=25)
        return r.returncode == 0
    except Exception:
        return False


def build_image_local(tag: str) -> None:
    if not local_docker_ok():
        die("本机 Docker 守护进程没起来。\n"
            "   · 启动 Docker Desktop 后重跑；或\n"
            "   · 加 --remote-build，把源码打包到 NAS 上构建（慢，但不需要本机 Docker）")
    cmd = ["docker", "build", "-f", str(DEPLOY_DIR / "Dockerfile"),
           "-t", f"rust_oa:{tag}", "-t", IMAGE_LATEST, str(ROOT)]
    log("    $ " + " ".join(cmd))
    t0 = time.time()
    proc = subprocess.run(cmd, cwd=str(ROOT))
    if proc.returncode != 0:
        die("本地镜像构建失败，请看上面的 docker build 输出")
    ok(f"镜像构建完成，用时 {time.time()-t0:.0f}s")


def export_image(tag: str, out: Path) -> None:
    # 同时导出 latest：docker save 只带显式列出的引用，单传 tag 会让远端缺 latest
    log(f"    $ docker save rust_oa:{tag} rust_oa:latest | gzip -1 > {out.name}")
    with out.open("wb") as f:
        p1 = subprocess.Popen(["docker", "save", f"rust_oa:{tag}", IMAGE_LATEST],
                              stdout=subprocess.PIPE)
        p2 = subprocess.Popen(["gzip", "-1", "-c"], stdin=p1.stdout, stdout=f)
        p1.stdout.close()  # type: ignore[union-attr]
        rc2 = p2.wait()
        rc1 = p1.wait()
    if rc1 != 0 or rc2 != 0:
        die("导出镜像失败")
    ok(f"{out.name}  {out.stat().st_size/1048576:.1f} MB")


def pack_source(out: Path) -> None:
    """把仓库源码打成 tar.gz（排除依赖/产物），供 NAS 上构建。"""
    def flt(ti: tarfile.TarInfo):
        name = ti.name.lstrip("./")
        for pat in TAR_EXCLUDES:
            if pat.startswith("deploy/"):
                continue
            if name == pat or name.startswith(pat + "/"):
                return None
        return ti

    with out.open("wb") as raw, gzip.GzipFile(fileobj=raw, mode="wb", compresslevel=6) as gz:
        with tarfile.open(fileobj=gz, mode="w") as tar:
            for item in sorted(ROOT.iterdir()):
                if item.name in {".git", "target", "node_modules", "data", "__pycache__"}:
                    continue
                tar.add(str(item), arcname=item.name, filter=flt)
    ok(f"{out.name}  {out.stat().st_size/1048576:.1f} MB")


def remote_build(remote: Remote, tag: str, cfg: dict, src_tar: Path) -> None:
    src_dir = posixpath.join(cfg["APP_DIR"], "src")
    remote.run(f"mkdir -p {shlex.quote(src_dir)}")
    tmp = posixpath.join(src_dir, "source.tar.gz")
    remote.put(src_tar, tmp)
    log("    在 NAS 上解包并构建（首次会拉基础镜像，约 15-30 分钟）")
    remote.run(f"cd {shlex.quote(src_dir)} && tar xzf source.tar.gz && rm -f source.tar.gz && "
               f"docker build -f deploy/Dockerfile -t rust_oa:{tag} -t {IMAGE_LATEST} .")


# ────────────────────────── 云端落地 ──────────────────────────
def remote_compose_up(remote: Remote, cfg: dict, force: bool = False) -> None:
    app_dir = shlex.quote(cfg["APP_DIR"])
    flag = " --force-recreate" if force else ""
    remote.run(f"cd {app_dir} && docker compose up -d{flag} --remove-orphans")


def container_image_id(remote: Remote) -> str:
    _, out = remote.run("docker inspect oa_app --format '{{.Image}}'", check=False, quiet=True)
    return out.strip()


def tag_image_id(remote: Remote, ref: str) -> str:
    _, out = remote.run(f"docker images {ref} --format '{{{{.ID}}}}'", check=False, quiet=True)
    return out.strip()


def write_remote_files(remote: Remote, cfg: dict, app_env: dict) -> None:
    app_dir = cfg["APP_DIR"]
    remote.run(f"mkdir -p {shlex.quote(app_dir)}")

    compose = COMPOSE_FILE.read_text(encoding="utf-8")
    remote.put_text(compose, posixpath.join(app_dir, "docker-compose.yml"))

    lines = [
        "# 由 deploy/deploy.py 自动生成，改这里不会被下次部署覆盖也无意义",
        f"PORT={cfg['APP_PORT']}",
        "RUST_LOG=info,sqlx=warn",
    ]
    for k, v in app_env.items():
        lines.append(f"{k}={v}")
    remote.put_text("\n".join(lines) + "\n", posixpath.join(app_dir, ".env"), mode=0o600)
    ok("compose + .env 已同步")


def prune_images(remote: Remote, cfg: dict, keep: int) -> None:
    _, out = remote.run(f"docker images rust_oa --format '{{{{.Tag}}}}'", quiet=True)
    tags = [t for t in out.split() if t and t != "latest" and re.match(r"^\d{8}-\d{6}", t)]
    tags.sort(reverse=True)
    old = tags[keep:]
    if not old:
        ok("没有需要清理的旧镜像")
        return
    for t in old:
        remote.run(f"docker rmi rust_oa:{t}", check=False, quiet=True)
    ok(f"清理旧镜像 {len(old)} 个，保留最近 {keep} 个")


def health_check(cfg: dict, remote: Remote, tries: int = 30) -> bool:
    url = f"http://{cfg['DEPLOY_HOST']}:{cfg['APP_PORT']}/healthz"
    log(f"    探测 {url}")
    for i in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=5) as resp:
                body = resp.read().decode("utf-8", "replace")
                if resp.status == 200 and "healthy" in body:
                    ok(f"外部访问正常：{url}")
                    return True
        except (urllib.error.URLError, OSError):
            pass
        time.sleep(2)
        if i == 5:
            warn("外部 5 次未通，改用容器内自检（可能是防火墙/端口映射问题）")
            rc, _ = remote.run(
                f"docker exec oa_app curl -fsS http://127.0.0.1:{cfg['APP_PORT']}/healthz",
                check=False, quiet=True)
            if rc == 0:
                warn("容器内健康，但外部不可达 —— 检查 NAS 防火墙是否放行 "
                     f"{cfg['APP_PORT']}")
                return True
    return False


# ────────────────────────── 子命令 ──────────────────────────
def cmd_deploy(args, cfg: dict) -> None:
    ts = datetime.now().strftime("%Y%m%d-%H%M%S")
    tag = args.tag or ts
    app_env = load_app_env()

    log(f"目标：{cfg['DEPLOY_USER']}@{cfg['DEPLOY_HOST']}:{cfg['DEPLOY_PORT']}  "
        f"目录 {cfg['APP_DIR']}")
    log(f"版本：{tag}    端口 {cfg['APP_PORT']}    构建方式："
        f"{'NAS 远程构建' if args.remote_build else '本机构建'}")

    remote = Remote(cfg)
    step("连接 NAS")
    remote.connect()
    ok(f"{cfg['DEPLOY_HOST']} 已连接")

    tmp_dir = ROOT / "deploy" / ".tmp"
    tmp_dir.mkdir(exist_ok=True)

    try:
        step("环境检查")
        _, dv = remote.run("docker version --format '{{.Server.Version}}'", quiet=True)
        ok(f"Docker {dv}")
        rc, _ = remote.run(f"test -w {shlex.quote(cfg['APP_DIR'])} || mkdir -p "
                           f"{shlex.quote(cfg['APP_DIR'])}", check=False, quiet=True)
        _, avail = remote.run("df -h --output=avail /vol1 2>/dev/null | tail -1", quiet=True)
        ok(f"/vol1 可用 {avail.strip()}，部署目录 {cfg['APP_DIR']}")

        if args.skip_build:
            step("跳过构建，复用现有 latest 镜像")
            _, img = remote.run("docker images -q rust_oa:latest", quiet=True)
            if not img.strip():
                die("NAS 上没有 rust_oa:latest，无法 --skip-build")
            ok("已确认 latest 镜像存在")
        elif args.remote_build:
            step("打包源码")
            src_tar = tmp_dir / f"rust_oa-src-{tag}.tar.gz"
            pack_source(src_tar)
            step("上传并在 NAS 上构建镜像")
            remote_build(remote, tag, cfg, src_tar)
            src_tar.unlink(missing_ok=True)
            ok("远程构建完成")
        else:
            step("构建镜像（本机 Docker）")
            build_image_local(tag)
            step("导出并通过 SFTP 上传镜像")
            img_tar = tmp_dir / f"rust_oa-{tag}.tar.gz"
            export_image(tag, img_tar)
            incoming = posixpath.join(cfg["APP_DIR"], "incoming")
            remote.run(f"mkdir -p {shlex.quote(incoming)}")
            remote.put(img_tar, posixpath.join(incoming, img_tar.name))
            img_tar.unlink(missing_ok=True)
            log("    $ docker load -i …")
            remote.run(f"docker load -i {shlex.quote(posixpath.join(incoming, img_tar.name))} && "
                       f"docker tag rust_oa:{tag} {IMAGE_LATEST} && "
                       f"rm -f {shlex.quote(posixpath.join(incoming, img_tar.name))}")
            ok("镜像已导入 NAS")

        step("同步 compose 与 .env")
        write_remote_files(remote, cfg, app_env)

        step("启动 / 更新容器")
        # 镜像 ID 变化才需要重建；--skip-build 的语义是"重启一下"，所以强制重建
        need_force = args.skip_build or container_image_id(remote) != tag_image_id(remote, IMAGE_LATEST)
        remote_compose_up(remote, cfg, force=need_force)
        remote.run("docker ps --filter name=oa_app --format '    {{.Names}}  {{.Status}}  {{.Ports}}'",
                   check=False, quiet=False)

        step("健康检查")
        healthy = health_check(cfg, remote)

        step("清理旧镜像")
        prune_images(remote, cfg, int(cfg["KEEP_IMAGES"]))

        remote.run(f"sh -c 'echo \"$(date -Is)  {tag}  ok\" >> "
                   f"{shlex.quote(posixpath.join(cfg['APP_DIR'], 'deploy-history.log'))}'",
                   check=False, quiet=True)

        log("")
        if healthy:
            log(f"✓ 部署成功：http://{cfg['DEPLOY_HOST']}:{cfg['APP_PORT']}")
        else:
            log(f"! 部署完成但健康检查未通过，看日志：python deploy/deploy.py logs")
            log(f"  镜像 tag：{tag}（可用 rollback 回退）")
            sys.exit(1)
    finally:
        remote.close()
        try:
            tmp_dir.rmdir()
        except OSError:
            pass


def cmd_status(cfg: dict) -> None:
    remote = Remote(cfg)
    remote.connect()
    try:
        print(f"== {cfg['DEPLOY_USER']}@{cfg['DEPLOY_HOST']} ==")
        remote.run("docker ps -a --filter name=oa_app "
                   "--format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'", check=False)
        remote.run("docker images rust_oa --format 'table {{.Tag}}\t{{.Size}}\t{{.CreatedSince}}'",
                   check=False)
        url = f"http://{cfg['DEPLOY_HOST']}:{cfg['APP_PORT']}/healthz"
        try:
            with urllib.request.urlopen(url, timeout=5) as r:
                print(f"\nhealthz: {r.status} {r.read().decode('utf-8', 'replace')}")
        except Exception as e:
            print(f"\nhealthz: 不可达 ({e})")
        rc, hist = remote.run(f"tail -5 {shlex.quote(cfg['APP_DIR'])}/deploy-history.log 2>/dev/null",
                             check=False, quiet=True)
        if hist:
            print("\n最近部署：\n" + hist)
    finally:
        remote.close()


def cmd_logs(cfg: dict, follow: bool) -> None:
    remote = Remote(cfg)
    remote.connect()
    try:
        flag = "-f " if follow else ""
        print("按 Ctrl+C 退出\n")
        remote.run(f"docker logs {flag}--tail 100 oa_app", check=False)
    except KeyboardInterrupt:
        pass
    finally:
        remote.close()


def cmd_rollback(cfg: dict) -> None:
    remote = Remote(cfg)
    remote.connect()
    try:
        # compose 里写的是 rust_oa:latest，Config.Image 拿不到真实版本，
        # 所以用同一镜像 ID 反查出 latest 对应的那个时间戳 tag 作为"当前版本"。
        _, rows = remote.run("docker images rust_oa --format '{{.Tag}} {{.ID}}'", quiet=True)
        pairs = [ln.rsplit(" ", 1) for ln in rows.splitlines() if " " in ln]
        versions = {t: i for t, i in pairs if re.match(r"^\d{8}-\d{6}", t)}
        latest_id = next((i for t, i in pairs if t == "latest"), "")

        ordered = sorted(versions, reverse=True)
        if len(ordered) < 2:
            die(f"可回退的历史镜像不足 2 个（当前只有 {len(ordered)} 个）")

        current = next((t for t in ordered if versions[t] == latest_id), None)
        if current is None:
            warn("latest 不对应任何时间戳 tag，直接回退到次新版本")
            target = ordered[1]
        else:
            idx = ordered.index(current)
            if idx + 1 >= len(ordered):
                die(f"{current} 已是最旧版本，没有更早的可回退")
            target = ordered[idx + 1]

        log(f"当前 {current or 'unknown'} → 回退到 {target}")
        remote.run(f"docker tag rust_oa:{target} {IMAGE_LATEST}")
        # compose 只认镜像名，镜像 ID 变了才需要强制重建
        need_force = container_image_id(remote) != tag_image_id(remote, IMAGE_LATEST)
        remote_compose_up(remote, cfg, force=need_force)
        if need_force:
            ok("镜像已切换，容器已重建")
        else:
            ok("目标镜像与当前容器一致，无需重建")
        if health_check(cfg, remote):
            log(f"\n✓ 已回退到 {target}（恢复到最新版本请重跑 deploy）")
        else:
            log("\n! 回退后健康检查未通过，请检查日志")
            sys.exit(1)
    finally:
        remote.close()


def main() -> None:
    ap = argparse.ArgumentParser(
        description="rust_oa 部署流水线（构建 → 传输 → NAS 上线）",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="示例:\n"
               "  python deploy/deploy.py                 本机构建并部署\n"
               "  python deploy/deploy.py --remote-build  NAS 上构建（本机无 Docker 时）\n"
               "  python deploy/deploy.py --skip-build    只重启容器\n"
               "  python deploy/deploy.py status|logs|rollback\n")
    ap.add_argument("action", nargs="?", default="deploy",
                    choices=["deploy", "status", "logs", "rollback"])
    ap.add_argument("--remote-build", action="store_true", help="把源码传上去在 NAS 构建")
    ap.add_argument("--skip-build", action="store_true", help="不构建，复用 latest 镜像")
    ap.add_argument("--tag", default="", help="指定镜像 tag（默认时间戳）")
    ap.add_argument("-f", "--follow", action="store_true", help="logs 时持续输出")
    args = ap.parse_args()

    cfg = load_config()
    if args.action == "deploy":
        cmd_deploy(args, cfg)
    elif args.action == "status":
        cmd_status(cfg)
    elif args.action == "logs":
        cmd_logs(cfg, args.follow)
    else:
        cmd_rollback(cfg)


if __name__ == "__main__":
    main()
