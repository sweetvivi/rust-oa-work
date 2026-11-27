# 三阶段构建：前端 → 后端 → 精简运行镜像
#
# 构建上下文必须是**仓库根目录**（因为要同时访问 web/、crates/、migrations/）：
#   docker build -f deploy/Dockerfile -t rust_oa:latest .
# 或在镜像已经 build / load 之后，用 deploy/docker-compose.yml 只负责运行。

# ---- 阶段 1：构建前端 ----
FROM node:22-bookworm-slim AS web

WORKDIR /app/web
# 先拷依赖清单，命中 Docker 层缓存（源码改动不会重装依赖）
COPY web/package.json web/package-lock.json ./
# 构建守护进程可能注入无效 DNS；联网安装前固定可用 DNS。
# 注意：新版 BuildKit 会把 /etc/resolv.conf 以只读方式挂进容器，写入会失败，
# 这里做成"能写就写、不能写就沿用守护进程 DNS"，避免整条构建被卡死。
# 仅为本次安装指定 npmmirror，避免镜像内 npm config 写入触发 npm 自身异常。
RUN (printf 'nameserver 223.5.5.5\nnameserver 119.29.29.29\n' > /etc/resolv.conf || true) \
    && npm_config_registry=https://registry.npmmirror.com npm ci --no-audit --no-fund

COPY web/ ./
RUN npm run build


# ---- 阶段 2：编译后端 ----
FROM rust:1-slim-bookworm AS server

WORKDIR /app

# **换 apt 源到阿里云**（直连 deb.debian.org 对国内约 100KB/s；阿里云 10MB/s+）。
# bookworm 的源文件是 DEB822 格式 /etc/apt/sources.list.d/debian.sources；
# 新旧两种位置都试一遍，sed 失败也不中断（|| true）。
RUN set -eux; \
    if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
        sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com|g' \
            /etc/apt/sources.list.d/debian.sources; \
    fi; \
    if [ -f /etc/apt/sources.list ]; then \
        sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com|g' \
            /etc/apt/sources.list; \
    fi

# sqlx 的 sqlite feature 链接系统 libsqlite3（不是 bundled），编译期要有头文件。
# 这些工具只在 server 阶段用，最终运行镜像不含编译器。
RUN (printf 'nameserver 223.5.5.5\nnameserver 119.29.29.29\n' > /etc/resolv.conf || true) \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
        pkg-config build-essential libsqlite3-dev ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# **换 cargo 源到 rsproxy.cn**（国内最稳的 crates.io 镜像，sparse 协议走 HTTP/2）。
ENV CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse
RUN mkdir -p /usr/local/cargo && printf '%s\n' \
    '[source.crates-io]' \
    "replace-with = 'rsproxy-sparse'" \
    '' \
    '[source.rsproxy-sparse]' \
    'registry = "sparse+https://rsproxy.cn/index/"' \
    '' \
    '[net]' \
    'git-fetch-with-cli = true' \
    > /usr/local/cargo/config.toml

# 依赖预编译层：只有 Cargo.toml / Cargo.lock 变了才重新编译依赖。
# workspace 每个成员都要有一份占位源码，否则 cargo 解析不到包。
COPY Cargo.toml Cargo.lock ./
COPY crates/oa-core/Cargo.toml crates/oa-core/Cargo.toml
COPY crates/oa-db/Cargo.toml crates/oa-db/Cargo.toml
COPY crates/oa-auth/Cargo.toml crates/oa-auth/Cargo.toml
COPY crates/oa-modules/Cargo.toml crates/oa-modules/Cargo.toml
COPY crates/oa-server/Cargo.toml crates/oa-server/Cargo.toml
RUN (printf 'nameserver 223.5.5.5\nnameserver 119.29.29.29\n' > /etc/resolv.conf || true) \
    && mkdir -p \
        crates/oa-core/src \
        crates/oa-db/src \
        crates/oa-auth/src \
        crates/oa-modules/src \
        crates/oa-server/src \
    && echo '' > crates/oa-core/src/lib.rs \
    && echo '' > crates/oa-db/src/lib.rs \
    && echo '' > crates/oa-auth/src/lib.rs \
    && echo '' > crates/oa-modules/src/lib.rs \
    && echo 'fn main() {}' > crates/oa-server/src/main.rs \
    && cargo build --release --locked -p oa-server \
    && rm -rf crates/*/src crates/*/target

# 真实源码。前端不进编译层，避免改页面就重编 Rust。
# Docker COPY 会保留宿主机文件的旧 mtime，cargo 会误判“源码比占位编译更旧”而跳过重编。
# touch 之后才会真正编译当前代码。
COPY crates/ ./crates/
RUN (printf 'nameserver 223.5.5.5\nnameserver 119.29.29.29\n' > /etc/resolv.conf || true) \
    && find crates -name '*.rs' -exec touch {} + \
    && cargo build --release --locked -p oa-server


# ---- 阶段 3：运行镜像 ----
FROM debian:bookworm-slim

# ca-certificates：出站 HTTPS
# curl：给 HEALTHCHECK 用
# libsqlite3-0：二进制动态链接 sqlite
RUN set -eux; \
    (printf 'nameserver 223.5.5.5\nnameserver 119.29.29.29\n' > /etc/resolv.conf || true); \
    if [ -f /etc/apt/sources.list.d/debian.sources ]; then \
        sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com|g' \
            /etc/apt/sources.list.d/debian.sources; \
    fi; \
    if [ -f /etc/apt/sources.list ]; then \
        sed -i 's|deb.debian.org|mirrors.aliyun.com|g; s|security.debian.org|mirrors.aliyun.com|g' \
            /etc/apt/sources.list; \
    fi; \
    apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl tzdata libsqlite3-0 \
    && rm -rf /var/lib/apt/lists/*

# 只放与安全无关的默认值；JWT / AES / 超管口令一律由运行环境（compose 的 .env）注入，
# 避免镜像里烘进密钥——镜像会被推送、转存、`docker save` 到处传。
ENV TZ=Asia/Shanghai \
    OA_SERVER_HOST=0.0.0.0 \
    OA_SERVER_PORT=12323 \
    OA_DATABASE_URL=sqlite://data/rust_oa.db \
    OA_MIGRATIONS_DIR=/app/migrations \
    OA_WEB_DIST=/app/web/dist \
    RUST_LOG=info,sqlx=warn

WORKDIR /app

COPY --from=server /app/target/release/oa-server /usr/local/bin/oa-server
COPY --from=web /app/web/dist ./web/dist
COPY migrations ./migrations

# 非 root 运行；data 目录给 SQLite。命名卷第一次挂载时会带上这里的属主。
RUN useradd --system --uid 10001 --create-home --home-dir /home/oa oa \
    && mkdir -p /app/data \
    && chown -R oa:oa /app
USER oa

EXPOSE 12323

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1:12323/healthz || exit 1

ENTRYPOINT ["oa-server"]
