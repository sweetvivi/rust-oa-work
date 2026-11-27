use super::{
    dto::{AssignPermissionsReq, PermissionItem, RoleItem, UpdateDataScopeReq},
    repo,
};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{extract::Path, Json};
use oa_auth::require_perm;
use oa_core::{error::AppResult, response::ApiResponse};

pub async fn list(state: AppStateExt, user: CurrentUser) -> AppResult<ApiResponse<Vec<RoleItem>>> {
    require_perm(&user.0, "role.read")?;
    Ok(ApiResponse::ok(repo::list(&state.db).await?))
}
pub async fn permissions(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<PermissionItem>>> {
    require_perm(&user.0, "role.read")?;
    Ok(ApiResponse::ok(repo::permissions(&state.db).await?))
}
pub async fn role_permissions(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<Vec<i64>>> {
    require_perm(&user.0, "role.read")?;
    Ok(ApiResponse::ok(
        repo::role_permissions(&state.db, id).await?,
    ))
}
pub async fn assign(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<AssignPermissionsReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "role.write")?;
    repo::assign(&state.db, id, &req.permission_ids).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}

pub async fn scope_departments(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<Vec<i64>>> {
    require_perm(&user.0, "role.read")?;
    Ok(ApiResponse::ok(
        repo::role_scope_departments(&state.db, id).await?,
    ))
}

pub async fn update_data_scope(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<UpdateDataScopeReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "role.write")?;
    repo::update_data_scope(&state.db, id, &req.data_scope, &req.dept_ids).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok": true})))
}
