use std::collections::HashMap;

use super::dto::{
    CreateProjectReq, CreateReportReq, CreatedReport, MyReportQuery, ProgressReq, ProjectItem,
    ProjectQuery, ReportCalendar, ReportDay, ReportItem, ReportMeta, ReportProjectOption, ReportQuery,
    ReportTag,
};
use oa_auth::{AuthUser, DataScopeKind};
use oa_core::error::{AppError, AppResult};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use uuid::Uuid;

pub(super) fn push_visibility(qb: &mut QueryBuilder<'_, Sqlite>, user: &AuthUser) {
    if user.is_super || user.data_scope == DataScopeKind::All {
        return;
    }
    qb.push(" AND (p.submitter_id=")
        .push_bind(user.user_id)
        .push(" OR p.manager_id=")
        .push_bind(user.user_id)
        .push(
            " OR EXISTS (SELECT 1 FROM project_members pm \
                WHERE pm.project_id=p.id AND pm.user_id=",
        )
        .push_bind(user.user_id)
        .push(")");
    if user.data_scope != DataScopeKind::SelfOnly && !user.scope_dept_ids.is_empty() {
        qb.push(" OR p.dept_id IN (");
        let mut departments = qb.separated(",");
        for id in &user.scope_dept_ids {
            departments.push_bind(*id);
        }
        departments.push_unseparated(")");
    }
    qb.push(")");
}

fn filters(qb: &mut QueryBuilder<'_, Sqlite>, q: &ProjectQuery, user: &AuthUser) {
    qb.push(" WHERE p.deleted_at IS NULL");
    if let Some(keyword) = q.keyword.as_deref().filter(|v| !v.trim().is_empty()) {
        let like = format!("%{}%", keyword.trim());
        qb.push(" AND (p.name LIKE ")
            .push_bind(like.clone())
            .push(" OR p.project_no LIKE ")
            .push_bind(like)
            .push(")");
    }
    if let Some(status) = q.status.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND p.status=").push_bind(status.to_owned());
    }
    push_visibility(qb, user);
}

pub async fn list(
    pool: &SqlitePool,
    q: &ProjectQuery,
    user: &AuthUser,
) -> AppResult<(Vec<ProjectItem>, i64)> {
    // budget 列在建表时声明为 NUMERIC，SQLite 会把 5000.0 这类整数值降级存成 INTEGER；
    // 而 sqlx 解码 Option<f64> 只认 REAL，于是抛 "mismatched types ... INTEGER"。
    // 读出时统一 CAST 成 REAL（sales / ai_channels 两处早已这么处理，这里补齐）。
    let mut qb=QueryBuilder::new(
      "SELECT p.id,p.project_no,p.name,p.customer_id,c.name customer_name,p.dept_id,d.name dept_name,\
       p.submitter_id,s.real_name submitter_name,p.manager_id,m.real_name manager_name,p.status,p.progress,\
       p.plan_start_at,p.plan_end_at,CAST(p.budget AS REAL) budget,p.remark,p.created_at FROM projects p \
       LEFT JOIN customers c ON c.id=p.customer_id LEFT JOIN depts d ON d.id=p.dept_id \
       LEFT JOIN users s ON s.id=p.submitter_id LEFT JOIN users m ON m.id=p.manager_id");

    filters(&mut qb, q, user);
    qb.push(" ORDER BY p.id DESC LIMIT ")
        .push_bind(q.page_size.clamp(1, 100) as i64)
        .push(" OFFSET ")
        .push_bind(q.page.saturating_sub(1) as i64 * q.page_size as i64);
    let items = qb.build_query_as::<ProjectItem>().fetch_all(pool).await?;
    let mut count = QueryBuilder::new("SELECT COUNT(*) FROM projects p");
    filters(&mut count, q, user);
    let total = count.build_query_scalar().fetch_one(pool).await?;
    Ok((items, total))
}

pub async fn create(pool: &SqlitePool, req: &CreateProjectReq, user: &AuthUser) -> AppResult<i64> {
    if req.name.trim().is_empty() {
        return Err(AppError::BadRequest("项目名称不能为空".into()));
    }
    let dept_id = req
        .dept_id
        .or(user.primary_dept_id)
        .ok_or_else(|| AppError::BadRequest("请选择项目归属部门".into()))?;
    let dept_exists: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM depts WHERE id=? AND status=1 AND deleted_at IS NULL",
    )
    .bind(dept_id)
    .fetch_one(pool)
    .await?;
    if dept_exists == 0 {
        return Err(AppError::BadRequest("项目归属部门不存在或已禁用".into()));
    }
    if !user.is_super
        && user.data_scope != DataScopeKind::All
        && !user.scope_dept_ids.contains(&dept_id)
    {
        return Err(AppError::Forbidden("无权在该部门创建项目".into()));
    }
    let progress = req.progress.unwrap_or(0).clamp(0, 100);
    let status = req.status.as_deref().unwrap_or(if progress > 0 {
        "in_progress"
    } else {
        "pending"
    });
    let no = format!(
        "P{}",
        &Uuid::new_v4().simple().to_string()[..10].to_uppercase()
    );
    let result=sqlx::query(
      "INSERT INTO projects(project_no,name,customer_id,dept_id,submitter_id,manager_id,status,progress,\
       plan_start_at,plan_end_at,budget,remark,created_at,updated_at) \
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
      .bind(no).bind(req.name.trim()).bind(req.customer_id).bind(dept_id)
      .bind(user.user_id).bind(req.manager_id).bind(status).bind(progress)
      .bind(&req.plan_start_at).bind(&req.plan_end_at).bind(req.budget).bind(&req.remark)
      .execute(pool).await?;
    Ok(result.last_insert_rowid())
}

pub(super) async fn ensure_access(
    pool: &SqlitePool,
    id: i64,
    user: &AuthUser,
) -> AppResult<()> {
    let mut query = QueryBuilder::new("SELECT COUNT(*) FROM projects p WHERE p.id=");
    query.push_bind(id).push(" AND p.deleted_at IS NULL");
    push_visibility(&mut query, user);
    let count: i64 = query.build_query_scalar().fetch_one(pool).await?;
    if count == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub async fn progress(
    pool: &SqlitePool,
    id: i64,
    req: &ProgressReq,
    user: &AuthUser,
) -> AppResult<()> {
    ensure_access(pool, id, user).await?;
    if !(0..=100).contains(&req.progress) {
        return Err(AppError::BadRequest("项目进度必须在 0-100 之间".into()));
    }
    let status = if req.progress == 100 {
        "done"
    } else {
        "in_progress"
    };
    let mut tx = pool.begin().await?;
    let result=sqlx::query("UPDATE projects SET progress=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL")
      .bind(req.progress).bind(status).bind(id).execute(&mut *tx).await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    sqlx::query("INSERT INTO project_logs(project_id,user_id,content,progress_snapshot,created_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)")
      .bind(id).bind(user.user_id).bind(req.content.as_deref().unwrap_or("更新项目进度")).bind(req.progress)
      .execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

/* ---------------- 项目日报 ---------------- */

const REPORT_STATUSES: [&str; 3] = ["done", "in_progress", "following"];

/// `+08:00` / `-05:00` / `UTC` / `Z` → 以秒为单位的偏移
fn parse_offset(raw: &str) -> i32 {
    let text = raw.trim();
    let body = text
        .trim_start_matches(|c: char| c.is_ascii_alphabetic())
        .trim();
    if body.is_empty() || body.eq_ignore_ascii_case("z") {
        return 0;
    }
    let sign = if body.starts_with('-') { -1 } else { 1 };
    let mut parts = body.trim_start_matches(['+', '-']).split(':');
    let hours: i32 = parts
        .next()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(8);
    let minutes: i32 = parts
        .next()
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(0);
    sign * (hours * 3600 + minutes * 60)
}

/// 服务端"今天"：按系统时区设置换算，避免服务器 UTC 与用户本地日期跨天。
async fn today(pool: &SqlitePool) -> AppResult<String> {
    let timezone = crate::setting::repo::timezone(pool).await?;
    let offset = chrono::FixedOffset::east_opt(parse_offset(&timezone))
        .unwrap_or_else(|| chrono::FixedOffset::east_opt(8 * 3600).unwrap());
    Ok(chrono::Utc::now()
        .with_timezone(&offset)
        .format("%Y-%m-%d")
        .to_string())
}

pub async fn report_meta(pool: &SqlitePool, user: &AuthUser) -> AppResult<ReportMeta> {
    let today = today(pool).await?;
    // 姓名一律取数据库里的真实姓名，前端只展示不接受输入
    let real_name: Option<String> =
        sqlx::query_scalar("SELECT real_name FROM users WHERE id=? AND deleted_at IS NULL")
            .bind(user.user_id)
            .fetch_optional(pool)
            .await?;
    let user_name = real_name
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| user.real_name.clone());
    Ok(ReportMeta { today, user_name })
}

/// 日报页的项目标签选项：只要求 project.report.read，不依赖 project.read
pub async fn report_project_options(
    pool: &SqlitePool,
    user: &AuthUser,
) -> AppResult<Vec<ReportProjectOption>> {
    let mut qb = QueryBuilder::new(
        "SELECT p.id,p.name,p.project_no FROM projects p WHERE p.deleted_at IS NULL",
    );
    push_visibility(&mut qb, user);
    qb.push(" ORDER BY p.name,p.id LIMIT 200");
    Ok(qb.build_query_as::<ReportProjectOption>().fetch_all(pool).await?)
}

/// 日报行（tags 单独查，避免在 sqlx 里做一对多映射）
#[derive(Debug, sqlx::FromRow)]
struct ReportRow {
    id: i64,
    user_id: i64,
    user_name: String,
    report_date: String,
    status: Option<String>,
    content: String,
    created_at: String,
}

fn parse_project_ids(raw: Option<&str>) -> Vec<i64> {
    let mut ids: Vec<i64> = Vec::new();
    if let Some(list) = raw.filter(|v| !v.trim().is_empty()) {
        for part in list.split(',') {
            if let Ok(id) = part.trim().parse::<i64>() {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
        }
    }
    ids
}

fn push_report_filters(qb: &mut QueryBuilder<'_, Sqlite>, q: &ReportQuery, user: &AuthUser) {
    qb.push(" WHERE 1=1");
    if let Some(month) = q.month.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        qb.push(" AND rr.report_date LIKE ")
            .push_bind(format!("{month}%"));
    }
    if let Some(date) = q.date.as_deref().filter(|v| !v.trim().is_empty()) {
        qb.push(" AND rr.report_date=").push_bind(date.trim().to_owned());
    }
    if let Some(keyword) = q.keyword.as_deref().filter(|v| !v.trim().is_empty()) {
        let like = format!("%{}%", keyword.trim());
        qb.push(" AND (rr.content LIKE ")
            .push_bind(like.clone())
            .push(" OR rr.user_name LIKE ")
            .push_bind(like)
            .push(")");
    }
    // 项目筛选就是标签筛选：命中任意一个标签即可
    let project_ids = parse_project_ids(q.project_ids.as_deref());
    if !project_ids.is_empty() {
        qb.push(
            " AND EXISTS (SELECT 1 FROM daily_report_projects t \
             WHERE t.report_id=rr.id AND t.project_id IN (",
        );
        let mut ids = qb.separated(",");
        for id in &project_ids {
            ids.push_bind(*id);
        }
        ids.push_unseparated("))");
    }
    if q.mine {
        qb.push(" AND rr.user_id=").push_bind(user.user_id);
        return;
    }
    if user.is_super || user.data_scope == DataScopeKind::All {
        return;
    }
    if user.data_scope == DataScopeKind::SelfOnly {
        qb.push(" AND rr.user_id=").push_bind(user.user_id);
        return;
    }
    // 部门 / 自定义范围：本人日报 + 标签项目落在数据范围内的团队日报
    qb.push(" AND (rr.user_id=").push_bind(user.user_id);
    qb.push(
        " OR EXISTS (SELECT 1 FROM daily_report_projects t \
         JOIN projects p ON p.id=t.project_id \
         WHERE t.report_id=rr.id AND p.deleted_at IS NULL",
    );
    if user.scope_dept_ids.is_empty() {
        qb.push(" AND 1=0");
    } else {
        qb.push(" AND p.dept_id IN (");
        let mut departments = qb.separated(",");
        for id in &user.scope_dept_ids {
            departments.push_bind(*id);
        }
        departments.push_unseparated(")");
    }
    qb.push("))");
}

async fn load_report_tags(
    pool: &SqlitePool,
    rows: &[ReportRow],
) -> AppResult<HashMap<i64, Vec<ReportTag>>> {
    if rows.is_empty() {
        return Ok(HashMap::new());
    }
    let mut qb = QueryBuilder::new(
        "SELECT drp.report_id,p.id,p.name,p.project_no FROM daily_report_projects drp \
         JOIN projects p ON p.id=drp.project_id WHERE drp.report_id IN (",
    );
    let mut ids = qb.separated(",");
    for row in rows {
        ids.push_bind(row.id);
    }
    ids.push_unseparated(") ORDER BY p.name");
    let list = qb
        .build_query_as::<(i64, i64, String, String)>()
        .fetch_all(pool)
        .await?;
    let mut map: HashMap<i64, Vec<ReportTag>> = HashMap::new();
    for (report_id, id, name, project_no) in list {
        map.entry(report_id).or_default().push(ReportTag {
            id,
            name,
            project_no,
        });
    }
    Ok(map)
}

/// 日历数据：某个月的所有日报，按日期分组、日期倒序；单次上限 1000 条
pub async fn report_calendar(
    pool: &SqlitePool,
    q: &ReportQuery,
    user: &AuthUser,
) -> AppResult<ReportCalendar> {
    let month = match q.month.as_deref().map(str::trim).filter(|v| !v.is_empty()) {
        Some(value) => value.to_string(),
        None => today(pool).await?.chars().take(7).collect(),
    };
    let mut qb = QueryBuilder::new(
        "SELECT rr.id,rr.user_id,rr.user_name,rr.report_date,rr.status,rr.content,rr.created_at \
         FROM daily_reports rr",
    );
    push_report_filters(&mut qb, q, user);
    qb.push(" ORDER BY rr.report_date DESC, rr.created_at ASC, rr.id ASC LIMIT 1000");
    let rows = qb.build_query_as::<ReportRow>().fetch_all(pool).await?;

    let mut tags = load_report_tags(pool, &rows).await?;
    let mut days: Vec<ReportDay> = Vec::new();
    let mut total: i64 = 0;
    for row in rows {
        total += 1;
        let date = row.report_date.clone();
        let item = ReportItem {
            id: row.id,
            user_id: row.user_id,
            user_name: row.user_name,
            report_date: row.report_date,
            status: row.status,
            content: row.content,
            created_at: row.created_at,
            tags: tags.remove(&row.id).unwrap_or_default(),
        };
        if let Some(day) = days.last_mut() {
            if day.date == date {
                day.count += 1;
                day.items.push(item);
                continue;
            }
        }
        days.push(ReportDay {
            date,
            count: 1,
            items: vec![item],
        });
    }
    Ok(ReportCalendar { month, total, days })
}

/// 本人日报列表（发布页下方，分页，最新在前）
pub async fn my_reports(
    pool: &SqlitePool,
    q: &MyReportQuery,
    user: &AuthUser,
) -> AppResult<(Vec<ReportItem>, i64)> {
    let rows = sqlx::query_as::<_, ReportRow>(
        "SELECT rr.id,rr.user_id,rr.user_name,rr.report_date,rr.status,rr.content,rr.created_at \
         FROM daily_reports rr WHERE rr.user_id=? \
         ORDER BY rr.report_date DESC, rr.id DESC LIMIT ? OFFSET ?",
    )
    .bind(user.user_id)
    .bind(q.page_size.clamp(1, 100) as i64)
    .bind(q.page.saturating_sub(1) as i64 * q.page_size as i64)
    .fetch_all(pool)
    .await?;
    let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM daily_reports WHERE user_id=?")
        .bind(user.user_id)
        .fetch_one(pool)
        .await?;
    let mut tags = load_report_tags(pool, &rows).await?;
    let items = rows
        .into_iter()
        .map(|row| ReportItem {
            id: row.id,
            user_id: row.user_id,
            user_name: row.user_name,
            report_date: row.report_date,
            status: row.status,
            content: row.content,
            created_at: row.created_at,
            tags: tags.remove(&row.id).unwrap_or_default(),
        })
        .collect();
    Ok((items, total))
}

pub async fn create_report(
    pool: &SqlitePool,
    req: &CreateReportReq,
    user: &AuthUser,
) -> AppResult<CreatedReport> {
    let content = req.content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::BadRequest("请填写日报内容".into()));
    }
    if content.chars().count() > 5000 {
        return Err(AppError::BadRequest("日报内容不能超过 5000 字".into()));
    }
    let status = req
        .status
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    if let Some(status) = status {
        if !REPORT_STATUSES.contains(&status) {
            return Err(AppError::BadRequest("无效的完成状态".into()));
        }
    }
    // 项目只是标签：选几个项目就有几个标签，但只写一条日报
    let mut project_ids: Vec<i64> = Vec::new();
    for id in &req.project_ids {
        if !project_ids.contains(id) {
            project_ids.push(*id);
        }
    }
    if project_ids.is_empty() {
        return Err(AppError::BadRequest("请选择日报关联的项目".into()));
    }
    for id in &project_ids {
        ensure_access(pool, *id, user).await?;
    }
    let meta = report_meta(pool, user).await?;
    let mut tx = pool.begin().await?;
    let result = sqlx::query(
        "INSERT INTO daily_reports(user_id,user_name,report_date,status,content,created_at,updated_at) \
         VALUES(?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    )
    .bind(user.user_id)
    .bind(&meta.user_name)
    .bind(&meta.today)
    .bind(status)
    .bind(&content)
    .execute(&mut *tx)
    .await?;
    let report_id = result.last_insert_rowid();
    for project_id in &project_ids {
        sqlx::query("INSERT OR IGNORE INTO daily_report_projects(report_id,project_id) VALUES(?,?)")
            .bind(report_id)
            .bind(project_id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(CreatedReport {
        id: report_id,
        report_date: meta.today,
    })
}
