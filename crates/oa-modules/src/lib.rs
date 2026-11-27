//! oa-modules：业务模块集合。每个子模块内部固定分层
//! (`model` / `dto` / `repo` / `service` / `handler` / `router`)，
//! 对外只暴露 `pub fn router() -> axum::Router<AppState>`。

pub mod middleware;
pub mod state;

pub mod ai_channel;
pub mod announcement;
pub mod customer;
pub mod dept;
pub mod dict;
pub mod notification;
pub mod position;
pub mod project;
pub mod role;
pub mod sales;
pub mod setting;
pub mod ticket;
pub mod user;

pub use state::AppState;
