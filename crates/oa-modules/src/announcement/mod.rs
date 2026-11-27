//! 仪表盘公告。登录用户可看，被授权的角色可发，超级管理员可改、可删、可调整发公告角色。
pub mod handler;
pub mod repo;

use crate::{middleware::jwt_auth, AppState};
use axum::{middleware::from_fn, routing::get, Router};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list).post(handler::create))
        .route("/publishers", get(handler::publishers).put(handler::update_publishers))
        .route("/:id", axum::routing::put(handler::update).delete(handler::remove))
        .route_layer(from_fn(jwt_auth))
}
