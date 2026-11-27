//! 站内信：工单到达、协助、分派、状态变更等消息。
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
        .route("/", get(handler::list))
        .route("/summary", get(handler::summary))
        .route("/read-all", post(handler::read_all))
        .route("/:id/read", post(handler::read_one))
        .route_layer(from_fn(jwt_auth))
}
