//! 部门组织树。
pub mod dto;
pub mod handler;
pub mod repo;
use crate::{middleware::jwt_auth, AppState};
use axum::{middleware::from_fn, routing::get, Router};
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list).post(handler::create))
        .route("/options", get(handler::options))
        .route("/:id/users", get(handler::users))
        .route("/:id", axum::routing::put(handler::update).delete(handler::delete))
        .route_layer(from_fn(jwt_auth))
}
