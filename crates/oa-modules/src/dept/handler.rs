use super::{
    dto::{DeptItem, DeptOption, DeptUserOption, SaveDeptReq},
    repo,
};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{extract::Path, Json};
use oa_auth::require_perm;
use oa_core::{error::AppResult, response::ApiResponse};

pub async fn list(state: AppStateExt, user: CurrentUser) -> AppResult<ApiResponse<Vec<DeptItem>>> {
    require_perm(&user.0, "dept.read")?;
    Ok(ApiResponse::ok(repo::list(&state.db).await?))
}
pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SaveDeptReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "dept.write")?;
    let id = repo::create(&state.db, &req).await?;
    Ok(ApiResponse::ok(serde_json::json!({"id":id})))
}
pub async fn update(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<SaveDeptReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "dept.write")?;
    repo::update(&state.db, id, &req).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}

pub async fn delete(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "dept.write")?;
    repo::soft_delete(&state.db, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}

/// 工单和项目表单需要部门选项，因此所有已登录用户均可读取精简列表。
pub async fn options(
    state: AppStateExt,
    _user: CurrentUser,
) -> AppResult<ApiResponse<Vec<DeptOption>>> {
    Ok(ApiResponse::ok(repo::options(&state.db).await?))
}

pub async fn users(
    state: AppStateExt,
    _user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<Vec<DeptUserOption>>> {
    Ok(ApiResponse::ok(repo::users(&state.db, id).await?))
}
