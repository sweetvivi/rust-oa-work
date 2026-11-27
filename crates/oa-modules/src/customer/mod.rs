//! 客户管理：真实 SQLite CRUD + RBAC + 数据范围过滤。

pub mod dto;
pub mod handler;
pub mod repo;

use crate::{middleware::jwt_auth, AppState};
use axum::{middleware::from_fn, routing::get, Router};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list).post(handler::create))
        .route(
            "/:id",
            axum::routing::put(handler::update).delete(handler::delete),
        )
        .route_layer(from_fn(jwt_auth))
}
