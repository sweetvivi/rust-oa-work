use super::{
    dto::{
        CreateProjectReq, CreateReportReq, CreatedReport, MyReportQuery, ProgressReq, ProjectItem,
        ProjectQuery, ReportCalendar, ReportItem, ReportMeta, ReportProjectOption, ReportQuery,
    },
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
    Query(q): Query<ProjectQuery>,
) -> AppResult<ApiResponse<Paged<ProjectItem>>> {
    require_perm(&user.0, "project.read")?;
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
    Json(req): Json<CreateProjectReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "project.write")?;
    let id = repo::create(&state.db, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({"id":id})))
}
pub async fn progress(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<ProgressReq>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "project.update_progress")?;
    repo::progress(&state.db, id, &req, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({"ok":true})))
}

/* ---------------- 项目日报 ---------------- */

/// 填写日报表单的上下文：服务端当天日期 + 当前用户真实姓名（发布页专用）
pub async fn report_meta(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<ReportMeta>> {
    require_perm(&user.0, "project.report.write")?;
    let meta = repo::report_meta(&state.db, &user.0).await?;
    Ok(ApiResponse::ok(meta))
}

/// 日报页的项目标签选项：查看看板与发布表单都需要
pub async fn report_project_options(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<ReportProjectOption>>> {
    if !user.0.has_perm("project.report.read") && !user.0.has_perm("project.report.write") {
        return Err(oa_core::error::AppError::Forbidden(
            "缺少权限: project.report.read".into(),
        ));
    }
    let items = repo::report_project_options(&state.db, &user.0).await?;
    Ok(ApiResponse::ok(items))
}

pub async fn report_list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<ReportQuery>,
) -> AppResult<ApiResponse<ReportCalendar>> {
    require_perm(&user.0, "project.report.read")?;
    let calendar = repo::report_calendar(&state.db, &q, &user.0).await?;
    Ok(ApiResponse::ok(calendar))
}

pub async fn report_create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<CreateReportReq>,
) -> AppResult<ApiResponse<CreatedReport>> {
    require_perm(&user.0, "project.report.write")?;
    let created = repo::create_report(&state.db, &req, &user.0).await?;
    Ok(ApiResponse::ok(created))
}

/// 我的日报列表：发布页下方展示本人提交过的日报
pub async fn report_mine(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<MyReportQuery>,
) -> AppResult<ApiResponse<Paged<ReportItem>>> {
    if !user.0.has_perm("project.report.read") && !user.0.has_perm("project.report.write") {
        return Err(oa_core::error::AppError::Forbidden(
            "缺少权限: project.report.read".into(),
        ));
    }
    let (items, total) = repo::my_reports(&state.db, &q, &user.0).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: q.page_size,
    }))
}
