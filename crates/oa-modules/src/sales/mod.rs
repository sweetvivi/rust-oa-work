//! 销售订单与多维分组报表。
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
        .route("/orders", get(handler::orders).post(handler::create))
        .route("/reports", post(handler::report))
        .route_layer(from_fn(jwt_auth))
}
