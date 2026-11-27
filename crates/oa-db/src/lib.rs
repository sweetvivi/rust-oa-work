//! oa-db：数据库连接池与迁移入口
//!
//! 目标：把 sqlx 连接池的初始化、健康检查、迁移执行统一在这里做，
//! 业务 crate 只拿一个 `SqlitePool` 用。

pub mod migrate;
pub mod pool;

pub use migrate::run_migrations;
pub use pool::{init_pool, DbPool};
