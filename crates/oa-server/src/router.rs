//! 全局路由聚合。每个业务模块只暴露一个 `router()`，在这里 nest 一次。
//! 若 `web/dist/` 存在（生产模式），把它挂成 fallback，一个端口同时服务 API + 前端。

use std::path::PathBuf;

use axum::http::{header, HeaderValue};
use axum::{routing::get, Json, Router};
use serde_json::json;
use tower::Layer;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;

use oa_modules::AppState;

pub fn build_router(state: AppState) -> Router {
    let api = Router::new()
        .nest("/auth", oa_modules::user::auth_router())
        .nest("/users", oa_modules::user::router())
        .nest("/depts", oa_modules::dept::router())
        .nest("/positions", oa_modules::position::router())
        .nest("/roles", oa_modules::role::router())
        .nest("/customers", oa_modules::customer::router())
        .nest("/tickets", oa_modules::ticket::router())
        .nest("/projects", oa_modules::project::router())
        .nest("/sales", oa_modules::sales::router())
        .nest("/ai", oa_modules::ai_channel::router())
        .nest("/settings", oa_modules::setting::router())
        .nest("/dicts", oa_modules::dict::router())
        .nest("/notifications", oa_modules::notification::router())
        .nest("/announcements", oa_modules::announcement::router());

    let mut app = Router::new()
        .route("/healthz", get(healthz))
        .nest("/api", api);

    // 若打包后的前端存在, 挂到根路径作为 fallback，实现"一个端口跑完整应用"
    if let Some(dist) = resolve_dist_dir() {
        tracing::info!(?dist, "挂载前端静态资源 (SPA 单端口模式)");
        let index = dist.join("index.html");

        // 缓存策略：
        //  - /assets/* 文件名带内容哈希，可以长缓存（immutable），升级后自然换成新文件；
        //  - index.html 必须每次回源，否则发布新版本后浏览器会继续用旧页面引旧 chunk，
        //    表现为"改了代码但界面没变"（只能靠用户手动强刷解决）。
        let assets = SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        )
        .layer(ServeDir::new(dist.join("assets")));
        let spa = SetResponseHeaderLayer::overriding(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache"),
        )
        .layer(ServeDir::new(&dist).fallback(ServeFile::new(index)));

        app = app.nest_service("/assets", assets).fallback_service(spa);
    } else {
        app = app.route("/", get(index_json));
    }
    app.with_state(state)
}

async fn index_json() -> Json<serde_json::Value> {
    Json(json!({
        "name": "rust_oa", "version": env!("CARGO_PKG_VERSION"),
        "hint": "前端未打包 (web/dist 不存在)，请启动 vite dev 或执行 python run.py build"
    }))
}

async fn healthz() -> Json<serde_json::Value> {
    Json(json!({ "code": 0, "msg": "ok", "data": { "status": "healthy" } }))
}

/// 定位 `web/dist/index.html`。允许两个位置：
///  - `<workspace>/web/dist`（源码运行）
///  - `<exe_dir>/web/dist`（拷贝二进制部署）
fn resolve_dist_dir() -> Option<PathBuf> {
    // 优先环境变量
    if let Ok(p) = std::env::var("OA_WEB_DIST") {
        let path = PathBuf::from(p);
        if path.join("index.html").exists() {
            return Some(path);
        }
    }
    // 相对 cwd
    let cwd_candidate = PathBuf::from("web").join("dist");
    if cwd_candidate.join("index.html").exists() {
        return Some(cwd_candidate);
    }
    // 相对可执行文件
    if let Ok(exe) = std::env::current_exe() {
        for up in [1usize, 2, 3, 4] {
            if let Some(base) = exe.ancestors().nth(up) {
                let cand: PathBuf = base.join("web").join("dist");
                if cand.join("index.html").exists() {
                    return Some(cand);
                }
            }
        }
    }
    None
}
