use super::{
    dto::{CustomerItem, CustomerQuery, SaveCustomerReq},
    repo,
};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{
    extract::{Path, Query},
    Json,
};
use oa_auth::require_perm;
use oa_core::{error::AppResult, pagination::Paged, response::ApiResponse};

pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<CustomerQuery>,
) -> AppResult<ApiResponse<Paged<CustomerItem>>> {
    require_perm(&user.0, "customer.read")?;
    let (items, total) = repo::list(&state.db, &q, &user.0).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: q.page_size,
    }))
}

pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SaveCustomerReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "customer.write")?;
    let id = repo::create(&state.db, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": id })))
}

pub async fn update(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<SaveCustomerReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "customer.write")?;
    repo::update(&state.db, id, &req).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn delete(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "customer.delete")?;
    repo::delete(&state.db, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}
