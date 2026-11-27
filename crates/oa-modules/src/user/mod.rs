//! 用户模块：登录 / refresh / me + 用户 CRUD。

pub mod dto;
pub mod handler;
pub mod repo;
pub mod service;

use axum::{
    middleware::from_fn,
    routing::{get, post},
    Router,
};

use crate::middleware::jwt_auth;
use crate::AppState;

/// 认证相关路由（挂在 /api/auth）。login/refresh 匿名可访问，其余需 JWT。
pub fn auth_router() -> Router<AppState> {
    let public = Router::new()
        .route("/login", post(handler::login))
        .route("/register", post(handler::register))
        .route("/refresh", post(handler::refresh));

    let private = Router::new()
        .route("/logout", post(handler::logout))
        .route("/me", get(handler::me))
        .route(
            "/profile",
            get(handler::profile).put(handler::update_profile),
        )
        .route_layer(from_fn(jwt_auth));

    public.merge(private)
}

/// 用户资源 CRUD 路由（挂在 /api/users），全部需要 JWT。
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handler::list_users).post(handler::create_user))
        .route(
            "/:id",
            get(handler::get_user)
                .put(handler::update_user)
                .delete(handler::delete_user),
        )
        .route_layer(from_fn(jwt_auth))
}
