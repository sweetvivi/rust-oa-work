//! AI 渠道 HTTP handler。

use std::sync::atomic::Ordering;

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
    AddMaintLogReq, ChannelBrief, ChannelQuery, ChannelTestLog, CreateChannelReq, FetchModelsReq,
    MaintLog, ModelTestSummary, SetOpsStatusReq, TestChannelReq, TestChannelResp, TestLogQuery,
    UpdateChannelReq,
};
use super::{repo, service};

pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<ChannelQuery>,
) -> AppResult<ApiResponse<Paged<ChannelBrief>>> {
    require_perm(&user.0, "ai_channel.read")?;
    let (items, total) = repo::list(
        &state.db,
        q.keyword.as_deref(),
        q.ops_status.as_deref(),
        q.supplier_id,
        q.offset(),
        q.limit(),
    )
    .await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: q.page_size,
    }))
}

pub async fn get(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<ChannelBrief>> {
    require_perm(&user.0, "ai_channel.read")?;
    let c = repo::get(&state.db, id).await?.ok_or(AppError::NotFound)?;
    Ok(ApiResponse::ok(c))
}

pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<CreateChannelReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_channel.sensitive_write")?;
    let id = service::create_channel(&state.0, req, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": id })))
}

pub async fn update(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<UpdateChannelReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_channel.sensitive_write")?;
    service::update_channel(&state.0, id, req, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn delete(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_channel.sensitive_write")?;
    let n = service::delete_channel(&state.0, id, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "deleted": n })))
}

pub async fn test_one(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TestChannelReq>,
) -> AppResult<ApiResponse<TestChannelResp>> {
    require_perm(&user.0, "ai_channel.test")?;
    let resp = service::test_channel(&state.0, id, req, Some(user.user_id), "manual").await?;
    Ok(ApiResponse::ok(resp))
}

pub async fn test_all(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_channel.test")?;
    let n = service::test_all(&state.0, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "enqueued": n })))
}

pub async fn test_status(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_channel.read")?;
    let running = state.channel_test_running.load(Ordering::Acquire);
    Ok(ApiResponse::ok(serde_json::json!({ "running": running })))
}

pub async fn test_logs(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Query(q): Query<TestLogQuery>,
) -> AppResult<ApiResponse<Paged<ChannelTestLog>>> {
    require_perm(&user.0, "ai_channel.read")?;
    let size = q.page_size.clamp(1, 200);
    let offset = q.page.saturating_sub(1) * size;
    let (items, total) = repo::list_test_logs(&state.db, id, q.success, offset, size).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: size,
    }))
}

pub async fn maint_logs(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Query(q): Query<PageQuery>,
) -> AppResult<ApiResponse<Paged<MaintLog>>> {
    require_perm(&user.0, "ai_channel.read")?;
    let (items, total) = repo::list_maint_logs(&state.db, id, q.offset(), q.limit()).await?;
    Ok(ApiResponse::ok(Paged::new(items, total, &q)))
}

/// 手动维护记录：渠道维护人或拥有敏感写权限者可添加
pub async fn add_maint_log(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<AddMaintLogReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let channel = repo::get(&state.db, id).await?.ok_or(AppError::NotFound)?;
    if channel.owner_user_id != Some(user.user_id) {
        require_perm(&user.0, "ai_channel.sensitive_write")?;
    }
    let summary = req.summary.trim();
    if summary.is_empty() || summary.chars().count() > 200 {
        return Err(AppError::BadRequest(
            "维护摘要不能为空且不超过 200 字".into(),
        ));
    }
    let detail = req
        .detail
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let log_id =
        repo::insert_maint_log(&state.db, id, Some(user.user_id), "note", summary, detail).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": log_id })))
}

pub async fn set_ops_status(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<SetOpsStatusReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "ai_ops.manage")?;
    service::set_ops_status(&state.0, id, req, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn list_models(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<Vec<super::models::ChannelModel>>> {
    require_perm(&user.0, "ai_channel.read")?;
    repo::get(&state.db, id).await?.ok_or(AppError::NotFound)?;
    Ok(ApiResponse::ok(super::models::list(&state.db, id).await?))
}

/// 整体替换模型（与编辑渠道时传 model_rows 等价）
pub async fn save_models(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(rows): Json<Vec<super::models::ModelInput>>,
) -> AppResult<ApiResponse<Vec<super::models::ChannelModel>>> {
    require_perm(&user.0, "ai_channel.sensitive_write")?;
    let req = UpdateChannelReq {
        model_rows: Some(rows),
        ..Default::default()
    };
    service::update_channel(&state.0, id, req, user.user_id).await?;
    Ok(ApiResponse::ok(super::models::list(&state.db, id).await?))
}

pub async fn test_models(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<ModelTestSummary>> {
    require_perm(&user.0, "ai_channel.test")?;
    Ok(ApiResponse::ok(
        service::test_models(&state.0, id, user.user_id).await?,
    ))
}

/// 获取上游模型列表（会使用密钥访问上游，需敏感写权限）
pub async fn fetch_models(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<FetchModelsReq>,
) -> AppResult<ApiResponse<Vec<String>>> {
    require_perm(&user.0, "ai_channel.sensitive_write")?;
    Ok(ApiResponse::ok(service::fetch_models(&state.0, req).await?))
}
