//! 字典（下拉、枚举）模块。
use crate::AppState;
use axum::Router;

pub fn router() -> Router<AppState> {
    Router::new()
}
