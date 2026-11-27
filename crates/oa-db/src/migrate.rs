//! 数据库迁移入口。使用 sqlx 内置 `migrate!` 宏，读取 `migrations/` 目录。
//!
//! 注意：`migrations/` 路径相对于 workspace 根（Cargo 会以 `CARGO_MANIFEST_DIR` 为基础解析），
//! 因此我们通过 `sqlx::migrate::Migrator::new` 显式加载相对 workspace 的目录。

use std::path::PathBuf;

use sqlx::migrate::Migrator;

use crate::pool::DbPool;

pub async fn run_migrations(pool: &DbPool) -> anyhow::Result<()> {
    let path = resolve_migrations_dir();
    tracing::info!(?path, "开始执行数据库迁移");
    let migrator = Migrator::new(path).await?;
    migrator.run(pool).await?;
    tracing::info!("数据库迁移完成");
    Ok(())
}

fn resolve_migrations_dir() -> PathBuf {
    // 优先使用环境变量，其次 workspace 根下的 migrations/
    if let Ok(p) = std::env::var("OA_MIGRATIONS_DIR") {
        return PathBuf::from(p);
    }
    // CARGO_MANIFEST_DIR 指向 crates/oa-db，向上两级即 workspace 根
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest
        .parent()
        .and_then(|p| p.parent())
        .map(|p| p.join("migrations"))
        .unwrap_or_else(|| PathBuf::from("./migrations"))
}
