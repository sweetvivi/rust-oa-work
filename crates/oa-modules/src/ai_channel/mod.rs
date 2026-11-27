//! AI 渠道管理与探测模块。参考 new-api 的 channel + channel-test 设计，
//! 面向 OA 场景增加维护人 / 联系方式 / 内部分类。

pub mod desk;
pub mod dto;
pub mod handler;
pub mod models;
pub mod ops;
pub mod probe;
pub mod repo;
pub mod service;
pub mod supplier;
pub mod upstream;

use axum::{
    extract::DefaultBodyLimit,
    middleware::from_fn,
    routing::{get, post, put},
    Router,
};

use crate::middleware::jwt_auth;
use crate::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/channels", get(handler::list).post(handler::create))
        .route("/channels/test-all", post(handler::test_all))
        .route("/channels/test-status", get(handler::test_status))
        .route("/channels/fetch-models", post(handler::fetch_models))
        .route("/upstream/probe", post(upstream::probe))
        .route("/upstream/proxy-test", post(upstream::proxy_test))
        .route(
            "/channels/:id/models",
            get(handler::list_models).put(handler::save_models),
        )
        .route("/channels/:id/models/test", post(handler::test_models))
        .route("/suppliers", get(supplier::list).post(supplier::create))
        .route("/suppliers/options", get(supplier::options))
        .route(
            "/suppliers/:id",
            get(supplier::get)
                .put(supplier::update)
                .delete(supplier::delete),
        )
        .route(
            "/channels/:id",
            get(handler::get)
                .put(handler::update)
                .delete(handler::delete),
        )
        .route("/channels/:id/test", post(handler::test_one))
        .route("/channels/:id/test-logs", get(handler::test_logs))
        .route(
            "/channels/:id/maint-logs",
            get(handler::maint_logs).post(handler::add_maint_log),
        )
        .route("/channels/:id/ops-status", post(handler::set_ops_status))
        .route("/ops/me", get(ops::me))
        .route("/ops/channels", get(ops::channels))
        .route("/ops/access", get(ops::get_access).put(ops::put_access))
        .route("/desk/:bucket", get(desk::list).put(desk::replace))
        .route("/desk/:bucket/:id", put(desk::upsert))
        .layer(DefaultBodyLimit::max(32 * 1024 * 1024))
        .route_layer(from_fn(jwt_auth))
}
