//! 用户模块 HTTP handler。

use axum::{
    extract::{Path, Query},
    Json,
};

use oa_auth::require_perm;
use oa_core::error::{AppError, AppResult};
use oa_core::pagination::{PageQuery, Paged};
use oa_core::response::ApiResponse;

use crate::middleware::{AppStateExt, CurrentUser};

use super::dto::{
    CreateUserReq, LoginReq, ProfileView, RefreshReq, RegisterReq, TokenPair, UpdateProfileReq,
    UpdateUserReq, UserBrief, UserDetail,
};
use super::{repo, service};

// ---------------- auth ----------------

pub async fn login(
    state: AppStateExt,
    Json(req): Json<LoginReq>,
) -> AppResult<ApiResponse<TokenPair>> {
    let tp = service::login(&state.0, req).await?;
    Ok(ApiResponse::ok(tp))
}

pub async fn refresh(
    state: AppStateExt,
    Json(req): Json<RefreshReq>,
) -> AppResult<ApiResponse<TokenPair>> {
    let tp = service::refresh(&state.0, &req.refresh_token).await?;
    Ok(ApiResponse::ok(tp))
}

pub async fn register(
    state: AppStateExt,
    Json(req): Json<RegisterReq>,
) -> AppResult<ApiResponse<TokenPair>> {
    let tp = service::register(&state.0, req).await?;
    Ok(ApiResponse::ok(tp))
}

pub async fn logout(_user: CurrentUser) -> AppResult<ApiResponse<serde_json::Value>> {
    // 无状态 JWT：客户端删除 token 即可。留待后续接 Redis 黑名单。
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn me(user: CurrentUser) -> AppResult<ApiResponse<oa_auth::AuthUser>> {
    Ok(ApiResponse::ok(user.0))
}

/// 个人资料：任何登录用户都可以查看和修改自己的姓名、联系方式
pub async fn profile(state: AppStateExt, user: CurrentUser) -> AppResult<ApiResponse<ProfileView>> {
    Ok(ApiResponse::ok(
        service::profile(&state.0, user.user_id).await?,
    ))
}

pub async fn update_profile(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<UpdateProfileReq>,
) -> AppResult<ApiResponse<ProfileView>> {
    Ok(ApiResponse::ok(
        service::update_profile(&state.0, user.user_id, req).await?,
    ))
}

// ---------------- users ----------------

pub async fn list_users(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<PageQuery>,
) -> AppResult<ApiResponse<Paged<UserBrief>>> {
    require_perm(&user.0, "user.read")?;
    let (items, total) = repo::list(&state.db, q.keyword.as_deref(), q.offset(), q.limit()).await?;
    Ok(ApiResponse::ok(Paged::new(items, total, &q)))
}

pub async fn get_user(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<UserDetail>> {
    require_perm(&user.0, "user.read")?;
    Ok(ApiResponse::ok(repo::get_detail(&state.db, id).await?))
}

pub async fn create_user(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<CreateUserReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "user.write")?;
    let id = service::create_user(&state.0, req).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": id })))
}

pub async fn update_user(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<UpdateUserReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "user.write")?;
    service::update_user(&state.0, id, req).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn delete_user(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "user.delete")?;
    if id == user.user_id {
        return Err(AppError::BadRequest("不能删除当前登录账号".into()));
    }
    let target = repo::get_detail(&state.db, id).await?;
    if target.user.username == "s1hai001" {
        return Err(AppError::BadRequest("不能删除系统超级管理员".into()));
    }
    let n = repo::soft_delete(&state.db, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "deleted": n })))
}
