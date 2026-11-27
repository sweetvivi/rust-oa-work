//! 挂载到 axum Router 的认证中间件。为了避开 `from_fn_with_state` 的类型传播问题，
//! 这里把 `AppState` 通过 `axum::Extension` 注入（在 oa-server 里 `.layer(Extension(state))`），
//! 中间件与 handler 都通过 `Extension<AppState>` 拿。

use axum::{
    body::Body,
    http::{header, Request},
    middleware::Next,
    response::Response,
    Extension,
};

use oa_auth::{verify_and_load, AuthUser};
use oa_core::error::{AppError, AppResult};

use crate::state::AppState;

/// JWT 认证中间件。从 `Authorization: Bearer <token>` 提取 token，
/// 校验后把 `AuthUser` 塞进 request extensions，供后续 handler 使用。
pub async fn jwt_auth(
    Extension(state): Extension<AppState>,
    mut req: Request<Body>,
    next: Next,
) -> AppResult<Response> {
    let auth_header = req
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();

    let token = auth_header
        .strip_prefix("Bearer ")
        .or_else(|| auth_header.strip_prefix("bearer "))
        .ok_or(AppError::Unauthorized)?;

    let user: AuthUser = verify_and_load(&state.db, &state.cfg.jwt.secret, token).await?;
    req.extensions_mut().insert(user);
    Ok(next.run(req).await)
}

/// handler 用 `CurrentUser` 参数即可自动拿到已认证用户。
pub type CurrentUser = axum::Extension<AuthUser>;

/// handler 用 `AppStateExt` 直接从 extension 拿 AppState（避免与 `State<T>` 泛型纠缠）。
pub type AppStateExt = axum::Extension<AppState>;
