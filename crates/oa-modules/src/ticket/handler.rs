use super::{dto::*, repo};
use crate::middleware::{AppStateExt, CurrentUser};
use axum::{
    extract::{Path, Query},
    Json,
};
use oa_auth::require_perm;
use oa_core::{error::AppResult, pagination::Paged, response::ApiResponse};
use serde::Deserialize;

type ActionResult = AppResult<ApiResponse<serde_json::Value>>;

fn ok() -> ActionResult {
    Ok(ApiResponse::ok(serde_json::json!({ "ok": true })))
}

pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<TicketQuery>,
) -> AppResult<ApiResponse<Paged<TicketItem>>> {
    require_perm(&user.0, "ticket.read")?;
    let (items, total) = repo::list(&state.db, &q, &user.0).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: q.page_size,
    }))
}

pub async fn counts(state: AppStateExt, user: CurrentUser) -> AppResult<ApiResponse<TicketCounts>> {
    require_perm(&user.0, "ticket.read")?;
    Ok(ApiResponse::ok(repo::counts(&state.db, &user.0).await?))
}

pub async fn categories(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<serde_json::Value>>> {
    require_perm(&user.0, "ticket.read")?;
    let rows = repo::categories(&state.db).await?;
    Ok(ApiResponse::ok(
        rows.into_iter()
            .map(|(id, name)| serde_json::json!({"id":id,"name":name}))
            .collect(),
    ))
}

#[derive(Debug, Deserialize)]
pub struct UserOptionQuery {
    pub keyword: Option<String>,
}

pub async fn user_options(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<UserOptionQuery>,
) -> AppResult<ApiResponse<Vec<UserOption>>> {
    require_perm(&user.0, "ticket.read")?;
    Ok(ApiResponse::ok(
        repo::user_options(&state.db, q.keyword.as_deref()).await?,
    ))
}

pub async fn detail(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<TicketDetail>> {
    require_perm(&user.0, "ticket.read")?;
    Ok(ApiResponse::ok(repo::detail(&state.db, id, &user.0).await?))
}

pub async fn events(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<Vec<TicketEventItem>>> {
    require_perm(&user.0, "ticket.read")?;
    Ok(ApiResponse::ok(repo::events(&state.db, id, &user.0).await?))
}

pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<CreateTicketReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.write")?;
    let id = repo::create(&state.db, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "id": id })))
}

pub async fn join(state: AppStateExt, user: CurrentUser, Path(id): Path<i64>) -> ActionResult {
    require_perm(&user.0, "ticket.write")?;
    repo::join(&state.db, id, &user.0).await?;
    ok()
}

pub async fn progress(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<AddProgressReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.write")?;
    repo::add_progress(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn complete(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TextReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.write")?;
    repo::complete(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn confirm(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TextReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.read")?;
    repo::confirm(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn reopen(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TextReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.read")?;
    repo::reopen(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn comment(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TextReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.read")?;
    repo::comment(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn urge(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<TextReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.read")?;
    repo::urge(&state.db, id, &req, &user.0).await?;
    ok()
}

pub async fn invite(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<InviteReq>,
) -> ActionResult {
    require_perm(&user.0, "ticket.write")?;
    let added = repo::invite(&state.db, id, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({ "added": added })))
}
