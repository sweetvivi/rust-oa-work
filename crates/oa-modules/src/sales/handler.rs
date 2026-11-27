use super::{
    dto::{CreateOrderReq, OrderItem, ReportReq, ReportRow},
    repo,
};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::Json;
use oa_auth::require_perm;
use oa_core::{error::AppResult, response::ApiResponse};

pub async fn orders(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<OrderItem>>> {
    require_perm(&user.0, "sales.order.read")?;
    Ok(ApiResponse::ok(repo::orders(&state.db, &user.0).await?))
}
pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<CreateOrderReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "sales.order.write")?;
    let id = repo::create(&state.db, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({"id":id})))
}
pub async fn report(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<ReportReq>,
) -> AppResult<ApiResponse<Vec<ReportRow>>> {
    require_perm(&user.0, "sales.report.view")?;
    Ok(ApiResponse::ok(
        repo::report(&state.db, &req, &user.0).await?,
    ))
}
