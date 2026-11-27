//! 角色与权限分配。
pub mod dto;
pub mod handler;
pub mod repo;

use crate::{middleware::jwt_auth, AppState};
use axum::{middleware::from_fn, routing::get, Router};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list))
        .route("/permissions", get(handler::permissions))
        .route(
            "/:id/permissions",
            get(handler::role_permissions).post(handler::assign),
        )
        .route(
            "/:id/data-scope",
            get(handler::scope_departments).put(handler::update_data_scope),
        )
        .route_layer(from_fn(jwt_auth))
}
