use super::{
    dto::{PositionItem, SavePositionReq},
    repo,
};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{extract::Path, Json};
use oa_auth::require_perm;
use oa_core::{error::AppResult, response::ApiResponse};
pub async fn list(s: AppStateExt, u: CurrentUser) -> AppResult<ApiResponse<Vec<PositionItem>>> {
    require_perm(&u.0, "position.read")?;
    Ok(ApiResponse::ok(repo::list(&s.db).await?))
}
pub async fn create(
    s: AppStateExt,
    u: CurrentUser,
    Json(r): Json<SavePositionReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&u.0, "position.write")?;
    let id = repo::create(&s.db, &r).await?;
    Ok(ApiResponse::ok(serde_json::json!({"id":id})))
}
pub async fn update(
    s: AppStateExt,
    u: CurrentUser,
    Path(id): Path<i64>,
    Json(r): Json<SavePositionReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&u.0, "position.write")?;
    repo::update(&s.db, id, &r).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}

pub async fn delete(
    s: AppStateExt,
    u: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&u.0, "position.write")?;
    repo::soft_delete(&s.db, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}
