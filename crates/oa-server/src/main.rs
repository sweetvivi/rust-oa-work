//! rust_oa 服务入口：加载配置 -> 初始化 DB 池 -> 装配路由 -> 启动 axum 监听。

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt, EnvFilter};

use oa_core::config::AppConfig;
use oa_db::init_pool;
use oa_modules::AppState;

mod bootstrap;
mod router;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // 1. 日志
    tracing_subscriber::registry()
        .with(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,sqlx=warn")),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    // 2. 配置
    let cfg = AppConfig::from_env()?;
    tracing::info!(host = %cfg.server.host, port = cfg.server.port, "loaded config");

    // 3. 数据库
    let pool = init_pool(&cfg.database.url, cfg.database.max_conns).await?;
    oa_db::run_migrations(&pool).await?;
    bootstrap::bootstrap_admin_if_needed(&pool).await?;

    // 4. 共享状态
    let state = AppState::new(Arc::new(cfg.clone()), pool)?;

    // 5. 路由 + 中间件
    let app: Router = router::build_router(state.clone())
        .layer(axum::Extension(state))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http());

    // 6. 监听
    let addr: SocketAddr = format!("{}:{}", cfg.server.host, cfg.server.port).parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "rust_oa listening");
    axum::serve(listener, app).await?;
    Ok(())
}
