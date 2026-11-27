//! 系统显示设置：全站时区、消息提示音。
pub mod handler;
pub mod repo;
mod synth;

use crate::{middleware::jwt_auth, AppState};
use axum::{middleware::from_fn, routing::get, Router};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/timezone", get(handler::timezone).put(handler::update_timezone))
        .route("/notify-sounds", get(handler::notify_sounds).put(handler::update_notify_sounds))
        .route("/notify-voices", get(handler::notify_voices))
        .route("/notify-sounds/synthesize", axum::routing::post(handler::synthesize_notify))
        .route_layer(from_fn(jwt_auth))
}
