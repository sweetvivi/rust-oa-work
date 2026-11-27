use super::repo::{self, AnnouncementBoard, PublisherSettings};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{extract::Path, Json};
use oa_core::{error::AppResult, response::ApiResponse};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct SaveAnnouncement {
    pub title: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct SavePublishers {
    #[serde(default)]
    pub role_ids: Vec<i64>,
}

pub async fn list(state: AppStateExt, user: CurrentUser) -> AppResult<ApiResponse<AnnouncementBoard>> {
    Ok(ApiResponse::ok(repo::board(&state.db, &user.0).await?))
}

pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(body): Json<SaveAnnouncement>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let id = repo::create(&state.db, &user.0, &body.title, &body.content).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": id })))
}

pub async fn update(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(body): Json<SaveAnnouncement>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    repo::update(&state.db, &user.0, id, &body.title, &body.content).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn remove(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    repo::remove(&state.db, &user.0, id).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn publishers(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<PublisherSettings>> {
    Ok(ApiResponse::ok(repo::publishers(&state.db, &user.0).await?))
}

pub async fn update_publishers(
    state: AppStateExt,
    user: CurrentUser,
    Json(body): Json<SavePublishers>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let role_ids = repo::update_publishers(&state.db, &user.0, &body.role_ids).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "role_ids": role_ids })))
}
