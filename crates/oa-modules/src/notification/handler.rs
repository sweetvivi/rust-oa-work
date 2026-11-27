use super::repo::{self, NotificationItem, NotificationSummary};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::extract::{Path, Query};
use oa_core::{error::AppResult, pagination::Paged, response::ApiResponse};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct NotificationQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    #[serde(default)]
    pub unread_only: bool,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

/// 站内信只与本人相关，登录即可访问，不需要额外权限点
pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<NotificationQuery>,
) -> AppResult<ApiResponse<Paged<NotificationItem>>> {
    let (items, total) =
        repo::list(&state.db, user.user_id, q.unread_only, q.page, q.page_size).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: q.page_size,
    }))
}

pub async fn summary(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<NotificationSummary>> {
    Ok(ApiResponse::ok(
        repo::summary(&state.db, user.user_id).await?,
    ))
}

pub async fn read_one(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let n = repo::mark_read(&state.db, user.user_id, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "updated": n })))
}

pub async fn read_all(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let n = repo::mark_all_read(&state.db, user.user_id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "updated": n })))
}
