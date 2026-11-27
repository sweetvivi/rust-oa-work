//! 问题工单 v2：发起人 → 处理部门（可多部门协助、多人参与）；
//! 状态 进行中 → 待确认 → 已完成，进展由处理人自由填写。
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
        .route("/counts", get(handler::counts))
        .route("/categories", get(handler::categories))
        .route("/user-options", get(handler::user_options))
        .route("/:id", get(handler::detail))
        .route("/:id/events", get(handler::events))
        .route("/:id/join", post(handler::join))
        .route("/:id/progress", post(handler::progress))
        .route("/:id/complete", post(handler::complete))
        .route("/:id/confirm", post(handler::confirm))
        .route("/:id/reopen", post(handler::reopen))
        .route("/:id/comment", post(handler::comment))
        .route("/:id/urge", post(handler::urge))
        .route("/:id/invite", post(handler::invite))
        .route_layer(from_fn(jwt_auth))
}
