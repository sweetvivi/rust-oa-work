//! SQLite 连接池初始化：
//! - 若 URL 指向文件路径，会自动创建父目录
//! - 启用 WAL + foreign_keys，兼顾并发与关系约束

use std::path::PathBuf;
use std::str::FromStr;
use std::time::Duration;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions};

pub type DbPool = SqlitePool;

pub async fn init_pool(database_url: &str, max_conns: u32) -> anyhow::Result<DbPool> {
    tracing::info!(%database_url, %max_conns, "初始化 SQLite 连接池");

    // 如果是文件路径 (sqlite:xxx.db / sqlite://xxx.db)，确保父目录存在
    if let Some(path) = extract_file_path(database_url) {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
    }

    let opts = SqliteConnectOptions::from_str(database_url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));

    let pool = SqlitePoolOptions::new()
        .max_connections(max_conns.max(1))
        .min_connections(1)
        .acquire_timeout(Duration::from_secs(10))
        .idle_timeout(Some(Duration::from_secs(600)))
        .connect_with(opts)
        .await?;

    let _: (i64,) = sqlx::query_as("SELECT 1").fetch_one(&pool).await?;
    tracing::info!("SQLite 连接池就绪");
    Ok(pool)
}

/// 从 `sqlite:foo.db` / `sqlite://foo.db` / `sqlite://./data/foo.db?mode=rwc` 里抽出文件路径
fn extract_file_path(url: &str) -> Option<PathBuf> {
    let s = url
        .strip_prefix("sqlite://")
        .or_else(|| url.strip_prefix("sqlite:"))?;
    if s.starts_with(":memory:") {
        return None;
    }
    let s = s.split('?').next().unwrap_or(s);
    Some(PathBuf::from(s))
}
