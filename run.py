#!/usr/bin/env python3
"""
rust_oa 一键启动脚本

用法示例:
    python run.py                 # 同时启动后端 (dev) 和前端 (Vite dev)
    python run.py backend         # 只启后端
    python run.py frontend        # 只启前端
    python run.py backend --release
    python run.py build           # 生产构建 (cargo release + web build)
    python run.py check           # cargo check --workspace
    python run.py migrate         # 只跑迁移 (启后端并等一次成功后退出)

前置条件:
    - 已安装 Rust (stable)
    - 已安装 Node.js 18+ 和 npm/pnpm
    - 已复制 .env.example -> .env 并按需修改

行为:
    - 自动读取 .env 里的键值对并作为本项目权威配置注入环境变量
    - 首次运行前端时自动执行 npm install
    - Ctrl+C 优雅停止所有子进程
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import base64
import secrets
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
ENV_FILE = ROOT / ".env"
ENV_EXAMPLE = ROOT / ".env.example"

# .env.example 里的占位默认值, 检测到就自动替换成随机值
PLACEHOLDER_JWT = "please_change_me_to_a_long_random_string_at_least_32_chars"
PLACEHOLDER_AES = "RmFrZUtleTMyQnl0ZXNGb3JBRVNfR0NNRW5jcnlwdF9DaGFuZ2VNZQ=="


def ensure_env() -> None:
    """确保 .env 存在, 并把占位密钥替换成随机值."""
    if not ENV_FILE.exists():
        if not ENV_EXAMPLE.exists():
            print("⚠ 未找到 .env 也未找到 .env.example, 跳过引导")
            return
        print("⚙ .env 不存在, 自动从 .env.example 拷贝一份")
        ENV_FILE.write_text(ENV_EXAMPLE.read_text(encoding="utf-8"), encoding="utf-8")

    text = ENV_FILE.read_text(encoding="utf-8")
    modified = False
    if f"OA_JWT_SECRET={PLACEHOLDER_JWT}" in text:
        text = text.replace(f"OA_JWT_SECRET={PLACEHOLDER_JWT}",
                            f"OA_JWT_SECRET={secrets.token_urlsafe(48)}")
        modified = True
        print("⚙ 已自动生成随机 OA_JWT_SECRET")
    if f"OA_AES_KEY_B64={PLACEHOLDER_AES}" in text:
        new_aes = base64.b64encode(secrets.token_bytes(32)).decode()
        text = text.replace(f"OA_AES_KEY_B64={PLACEHOLDER_AES}",
                            f"OA_AES_KEY_B64={new_aes}")
        modified = True
        print("⚙ 已自动生成随机 OA_AES_KEY_B64 (32 字节)")
    # 如果没有 admin 引导变量, 补上账号并**随机生成**口令（不再写死默认密码，
    # 否则真实口令会随源码一起进版本库）
    if "OA_BOOTSTRAP_ADMIN_USER" not in text:
        if not text.endswith("\n"):
            text += "\n"
        boot_pwd = secrets.token_urlsafe(9)
        text += (
            "\n# 首次启动 bootstrap 一个超级管理员 (users 表为空时才会创建)\n"
            "OA_BOOTSTRAP_ADMIN_USER=s1hai001\n"
            f"OA_BOOTSTRAP_ADMIN_PASSWORD={boot_pwd}\n"
        )
        modified = True
        print(f"⚙ 已生成初始超管口令: {boot_pwd}  (账号 s1hai001，仅首次启动生效，登录后请自行改密)")
    if modified:
        ENV_FILE.write_text(text, encoding="utf-8")


def load_dotenv() -> None:
    """把 .env 里的键值对加载进 os.environ，并覆盖父 shell 中的同名残留值。"""
    if not ENV_FILE.exists():
        return
    for raw in ENV_FILE.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key, val = key.strip(), val.strip().strip('"').strip("'")
        if key:
            # .env 是本项目的权威配置，避免父 shell 残留变量把端口/数据库指向其他环境
            os.environ[key] = val


def find_node_pm(prefer: str | None = None) -> tuple[str | None, str | None]:
    """返回 (可执行路径, 名字). 默认 npm 优先 (pnpm 常有 build-scripts 限制)."""
    order = (prefer, "npm", "pnpm") if prefer else ("npm", "pnpm")
    for name in order:
        if not name:
            continue
        exe = shutil.which(name)
        if exe:
            return exe, name
    return None, None


def is_batch(exe: str) -> bool:
    return os.name == "nt" and exe.lower().endswith((".cmd", ".bat"))


class Runner:
    """维护多个子进程, 任一退出即停止全部, 支持 Ctrl+C 收尾."""

    def __init__(self) -> None:
        self.procs: list[tuple[str, subprocess.Popen]] = []
        self.stopping = False

    def spawn(self, name: str, args: list[str], cwd: Path | None = None) -> subprocess.Popen:
        cwd_str = str(cwd or ROOT)
        print(f"▶ [{name}] {' '.join(args)}  (cwd={cwd_str})")
        # Windows 上 npm/pnpm 是 .cmd, 需要 shell=True 才能可靠执行
        if is_batch(args[0]):
            proc = subprocess.Popen(subprocess.list2cmdline(args), cwd=cwd_str, shell=True)
        else:
            proc = subprocess.Popen(args, cwd=cwd_str)
        self.procs.append((name, proc))
        return proc

    def wait_all(self) -> int:
        try:
            while any(p.poll() is None for _, p in self.procs):
                for name, p in self.procs:
                    rc = p.poll()
                    if rc is not None and not self.stopping:
                        print(f"⚠ [{name}] 已退出 (rc={rc}), 正在停止其它进程…")
                        self.terminate_all()
                        return rc
                time.sleep(0.5)
        except KeyboardInterrupt:
            print("\n收到 Ctrl+C, 正在停止…")
            self.terminate_all()
            return 130
        return 0

    def terminate_all(self) -> None:
        self.stopping = True
        for _, p in self.procs:
            if p.poll() is None:
                try: p.terminate()
                except Exception: pass
        for _, p in self.procs:
            try: p.wait(timeout=10)
            except Exception:
                try: p.kill()
                except Exception: pass


def _run_pm(pm_exe: str, args: list[str], cwd: Path) -> int:
    """执行 pm 命令 (Windows .cmd 走 shell=True), 返回 rc, 不抛。"""
    full = [pm_exe] + args
    if is_batch(pm_exe):
        return subprocess.call(subprocess.list2cmdline(full), cwd=str(cwd), shell=True)
    return subprocess.call(full, cwd=str(cwd))


def _pm_install_with_fallback(prefer: str | None = None) -> tuple[str, str]:
    """尝试用首选 pm 装依赖; 失败自动回退到另一款 (npm ↔ pnpm)."""
    pm_exe, pm_name = find_node_pm(prefer)
    if not pm_exe:
        sys.exit("❌ 未找到 npm 或 pnpm, 请先安装 Node.js 18+")
    print(f"首次运行, 使用 {pm_name} 安装前端依赖 (可能需要几分钟)…")
    rc = _run_pm(pm_exe, ["install"], WEB_DIR)
    if rc == 0:
        return pm_exe, pm_name
    # 失败: 尝试另一款
    other = "npm" if pm_name == "pnpm" else "pnpm"
    other_exe = shutil.which(other)
    if other_exe:
        print(f"⚠ {pm_name} install 失败 (rc={rc}), 改用 {other} 重试…")
        rc2 = _run_pm(other_exe, ["install"], WEB_DIR)
        if rc2 == 0:
            return other_exe, other
        sys.exit(f"❌ {other} install 也失败 (rc={rc2}), 请手动进入 web/ 排查")
    sys.exit(f"❌ {pm_name} install 失败 (rc={rc}), 且未找到备用包管理器")


def start_backend(runner: Runner, release: bool) -> None:
    ensure_env()
    load_dotenv()
    _check_required_env()
    args = ["cargo", "run", "-p", "oa-server"]
    if release:
        args.append("--release")
    runner.spawn("backend", args)


def _check_required_env() -> None:
    required = ["OA_DATABASE_URL", "OA_JWT_SECRET", "OA_AES_KEY_B64"]
    missing = [k for k in required if not os.environ.get(k)]
    if missing:
        sys.exit(
            "❌ 缺少必要环境变量: " + ", ".join(missing) +
            "\n   请检查 .env 文件, 或在 shell 里手动 export/set"
        )


def start_frontend(runner: Runner, do_install: bool, prefer_pm: str | None) -> None:
    # 单独启动前端时也加载 .env，确保横幅能正确显示端口与初始管理员信息
    ensure_env()
    load_dotenv()
    node_modules = WEB_DIR / "node_modules"
    if do_install and not node_modules.exists():
        pm_exe, pm_name = _pm_install_with_fallback(prefer_pm)
    else:
        pm_exe, pm_name = find_node_pm(prefer_pm)
        if not pm_exe:
            sys.exit("❌ 未找到 npm 或 pnpm, 请先安装 Node.js 18+")
    runner.spawn("frontend", [pm_exe, "run", "dev"], cwd=WEB_DIR)


def do_build(prefer_pm: str | None) -> None:
    ensure_env()
    load_dotenv()
    print("=== 后端: cargo build --release ===")
    subprocess.check_call(["cargo", "build", "--release"], cwd=str(ROOT))
    if not (WEB_DIR / "node_modules").exists():
        _pm_install_with_fallback(prefer_pm)
    pm_exe, _ = find_node_pm(prefer_pm)
    if pm_exe:
        print("=== 前端: build ===")
        rc = _run_pm(pm_exe, ["run", "build"], WEB_DIR)
        if rc != 0:
            sys.exit(f"❌ 前端构建失败 rc={rc}")
    print("✅ 构建完成: target/release/oa-server(.exe) + web/dist/")


def do_check() -> None:
    subprocess.check_call(["cargo", "check", "--workspace"], cwd=str(ROOT))


def main() -> None:
    ap = argparse.ArgumentParser(
        description="rust_oa 一键启动 (backend + frontend)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="示例:\n"
               "  python run.py                同时跑后端和前端 dev\n"
               "  python run.py backend        只跑后端\n"
               "  python run.py frontend       只跑前端\n"
               "  python run.py backend --release\n"
               "  python run.py build          生产构建（不启动）\n"
               "  python run.py prod           打包 + 启动 release，一个端口跑全栈\n"
               "  python run.py check          cargo check\n",
    )
    ap.add_argument("target", nargs="?", default="all",
                    choices=["all", "backend", "frontend", "build", "check", "prod"])
    ap.add_argument("--release", action="store_true", help="后端使用 release 模式")
    ap.add_argument("--no-web-install", action="store_true",
                    help="即便 node_modules 缺失也不自动装依赖")
    ap.add_argument("--pm", choices=["npm", "pnpm"], default=None,
                    help="指定前端包管理器 (默认 npm, 装不上时自动尝试另一个)")
    args = ap.parse_args()

    if args.target == "build":
        do_build(args.pm); return
    if args.target == "check":
        do_check(); return
    if args.target == "prod":
        # 单端口生产模式：先打包前端 -> 启后端 release，axum 自动挂 web/dist
        do_build(args.pm)
        runner = Runner()
        start_backend(runner, release=True)
        _print_banner("prod")
        sys.exit(runner.wait_all())

    runner = Runner()
    if args.target in ("all", "backend"):
        start_backend(runner, args.release)
    if args.target in ("all", "frontend"):
        start_frontend(runner, do_install=not args.no_web_install, prefer_pm=args.pm)

    if not runner.procs:
        sys.exit("没有可运行的目标")
    _print_banner(args.target)
    sys.exit(runner.wait_all())


def _print_banner(target: str) -> None:
    port = os.environ.get("OA_SERVER_PORT", "12323")
    admin_u = os.environ.get("OA_BOOTSTRAP_ADMIN_USER") or "(未配置)"
    admin_p = os.environ.get("OA_BOOTSTRAP_ADMIN_PASSWORD") or "(未配置)"
    print("─" * 62)
    if target == "backend":
        print(f"  后端 API   : http://localhost:{port}")
        print(f"  Web 单端口 : 若 web/dist 存在, 同一端口也直接返回前端")
    elif target == "frontend":
        print(f"  前端 (dev) : http://localhost:5273  ← 浏览器打开这个")
        print(f"  后端 API   : http://localhost:{port}  (Vite 已把 /api 转过去)")
    elif target == "prod":
        print(f"  ▶ 单端口生产模式 : http://localhost:{port}     (前端 + /api 一体)")
    else:  # all
        print(f"  ▶ 浏览器打开  : http://localhost:5273     ← 开发模式入口")
        print(f"    Vite dev  : http://localhost:5273  (HMR)")
        print(f"    后端 API  : http://localhost:{port}  (被 Vite /api 反代)")
        print(f"    单端口模式: python run.py build 后, http://localhost:{port} 就同时是前端+API")
    print(f"  超管账号   : {admin_u} / {admin_p}  (首次启动 users 表为空时自动创建)")
    print("  按 Ctrl+C 停止")
    print("─" * 62)


if __name__ == "__main__":
    main()
