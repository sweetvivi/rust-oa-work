//! 项目管理：提交人、经办人、计划周期与进度日志。
pub mod dto;
pub mod handler;
pub mod repo;

use crate::{middleware::jwt_auth, AppState};
use axum::{
    middleware::from_fn,
    routing::{get, post},
    Router,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list).post(handler::create))
        .route("/:id/progress", post(handler::progress))
        // 日报：静态段在前，避免与 /:id 动态段相互影响
        .route(
            "/reports",
            get(handler::report_list).post(handler::report_create),
        )
        .route("/reports/meta", get(handler::report_meta))
        .route("/reports/projects", get(handler::report_project_options))
        .route("/reports/mine", get(handler::report_mine))
        .route_layer(from_fn(jwt_auth))
}
