//! 问题工单 v2 数据访问与业务规则。
//! 状态：processing 进行中 → resolved 待确认 → closed 已完成；谁处理谁就是参与人。

use super::dto::*;
use crate::notification::repo as notify;
use chrono::{Duration, Utc};
use oa_auth::{AuthUser, DataScopeKind};
use oa_core::error::{AppError, AppResult};
use sqlx::{QueryBuilder, Sqlite, SqliteConnection, SqlitePool};
use uuid::Uuid;

fn push_ids(qb: &mut QueryBuilder<'_, Sqlite>, ids: &[i64]) {
    let mut list = qb.separated(",");
    for id in ids {
        list.push_bind(*id);
    }
    list.push_unseparated(")");
}

fn sees_all(user: &AuthUser) -> bool {
    user.is_super || user.data_scope == DataScopeKind::All
}

/// 可见：发起人、参与人、处理/协助/发起部门在数据范围内；全量范围看全部
fn push_visibility(qb: &mut QueryBuilder<'_, Sqlite>, user: &AuthUser) {
    if sees_all(user) {
        return;
    }
    qb.push(" AND (t.submitter_id = ")
        .push_bind(user.user_id)
        .push(
            " OR EXISTS (SELECT 1 FROM ticket_participants p WHERE p.ticket_id=t.id AND p.user_id=",
        )
        .push_bind(user.user_id)
        .push(")");
    if !user.scope_dept_ids.is_empty() {
        qb.push(" OR t.target_dept_id IN (");
        push_ids(qb, &user.scope_dept_ids);
        qb.push(" OR t.submit_dept_id IN (");
        push_ids(qb, &user.scope_dept_ids);
        qb.push(" OR EXISTS (SELECT 1 FROM ticket_assist_depts ad WHERE ad.ticket_id=t.id AND ad.dept_id IN (");
        push_ids(qb, &user.scope_dept_ids);
        qb.push(")");
    }
    qb.push(")");
}

/// 列表视角
fn push_view(qb: &mut QueryBuilder<'_, Sqlite>, view: &str, user: &AuthUser) {
    match view {
        "dept" if user.dept_ids.is_empty() => {
            qb.push(" AND 1=0");
        }
        "dept" => {
            qb.push(" AND (t.target_dept_id IN (");
            push_ids(qb, &user.dept_ids);
            qb.push(" OR EXISTS (SELECT 1 FROM ticket_assist_depts ad WHERE ad.ticket_id=t.id AND ad.dept_id IN (");
            push_ids(qb, &user.dept_ids);
            qb.push("))");
        }
        "mine" => {
            qb.push(" AND EXISTS (SELECT 1 FROM ticket_participants p WHERE p.ticket_id=t.id AND p.user_id=")
                .push_bind(user.user_id)
                .push(")");
        }
        "initiated" => {
            qb.push(" AND t.submitter_id = ").push_bind(user.user_id);
        }
        "confirm" => {
            qb.push(" AND t.status='resolved' AND t.submitter_id = ")
                .push_bind(user.user_id);
        }
        _ => {}
    }
}

fn push_filters(qb: &mut QueryBuilder<'_, Sqlite>, query: &TicketQuery, user: &AuthUser) {
    qb.push(" WHERE t.deleted_at IS NULL");
    if let Some(keyword) = query
        .keyword
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        let like = format!("%{keyword}%");
        qb.push(" AND (t.title LIKE ")
            .push_bind(like.clone())
            .push(" OR t.ticket_no LIKE ")
            .push_bind(like)
            .push(")");
    }
    if let Some(status) = query.status.as_deref().filter(|v| !v.is_empty()) {
        if status == "open" {
            // 未完成 = 进行中 + 待确认
            qb.push(" AND t.status <> 'closed'");
        } else {
            qb.push(" AND t.status = ").push_bind(status.to_owned());
        }
    }
    if let Some(priority) = query.priority.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND t.priority = ").push_bind(priority.to_owned());
    }
    if let Some(id) = query.id {
        qb.push(" AND t.id = ").push_bind(id);
    }
    if let Some(view) = query.view.as_deref() {
        push_view(qb, view, user);
    }
    push_visibility(qb, user);
}

const ITEM_SELECT: &str = "SELECT t.id,t.ticket_no,t.title,t.description,t.category_id,\
     tc.name category_name,t.priority,t.status,t.submitter_id,s.real_name submitter_name,\
     t.submit_dept_id,sd.name submit_dept_name,t.target_dept_id,td.name target_dept_name,\
     (SELECT GROUP_CONCAT(ad.dept_id) FROM ticket_assist_depts ad WHERE ad.ticket_id=t.id) assist_dept_ids,\
     (SELECT GROUP_CONCAT(d.name,'、') FROM ticket_assist_depts ad INNER JOIN depts d ON d.id=ad.dept_id \
      WHERE ad.ticket_id=t.id) assist_dept_names,\
     t.progress_label,t.progress_icon,t.progress_color,t.progress_at,\
     (SELECT COUNT(*) FROM ticket_participants p WHERE p.ticket_id=t.id AND p.action_count>0) participant_count,\
     (SELECT GROUP_CONCAT(u.real_name,'、') FROM ticket_participants p INNER JOIN users u ON u.id=p.user_id \
      WHERE p.ticket_id=t.id AND p.action_count>0) participant_names,\
     t.sla_deadline,t.resolved_at,t.closed_at,t.created_at,t.updated_at FROM tickets t \
     LEFT JOIN ticket_categories tc ON tc.id=t.category_id LEFT JOIN users s ON s.id=t.submitter_id \
     LEFT JOIN depts sd ON sd.id=t.submit_dept_id LEFT JOIN depts td ON td.id=t.target_dept_id";

pub async fn list(
    pool: &SqlitePool,
    query: &TicketQuery,
    user: &AuthUser,
) -> AppResult<(Vec<TicketItem>, i64)> {
    let mut items = QueryBuilder::new(ITEM_SELECT);
    push_filters(&mut items, query, user);
    // 未完成在前，其次按优先级，最后按最近更新
    items
        .push(
            " ORDER BY CASE t.status WHEN 'resolved' THEN 0 WHEN 'processing' THEN 1 ELSE 2 END,\
             CASE t.priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END,\
             t.updated_at DESC,t.id DESC LIMIT ",
        )
        .push_bind(query.page_size.clamp(1, 100) as i64)
        .push(" OFFSET ")
        .push_bind(query.page.saturating_sub(1) as i64 * query.page_size.clamp(1, 100) as i64);
    let mut rows = items.build_query_as::<TicketItem>().fetch_all(pool).await?;
    annotate(pool, &mut rows, user).await?;
    let mut count = QueryBuilder::new("SELECT COUNT(*) FROM tickets t");
    push_filters(&mut count, query, user);
    let total = count.build_query_scalar().fetch_one(pool).await?;
    Ok((rows, total))
}

/// 各视角未完成数量（待我确认按待确认计）
pub async fn counts(pool: &SqlitePool, user: &AuthUser) -> AppResult<TicketCounts> {
    let mut out = TicketCounts::default();
    for view in ["dept", "mine", "initiated", "confirm", "all"] {
        let mut qb = QueryBuilder::new(
            "SELECT COUNT(*) FROM tickets t WHERE t.deleted_at IS NULL AND t.status <> 'closed'",
        );
        push_view(&mut qb, view, user);
        push_visibility(&mut qb, user);
        let n: i64 = qb.build_query_scalar().fetch_one(pool).await?;
        match view {
            "dept" => out.dept = n,
            "mine" => out.mine = n,
            "initiated" => out.initiated = n,
            "confirm" => out.confirm = n,
            _ => out.all = n,
        }
    }
    Ok(out)
}

pub async fn categories(pool: &SqlitePool) -> AppResult<Vec<(i64, String)>> {
    Ok(
        sqlx::query_as("SELECT id,name FROM ticket_categories WHERE status=1 ORDER BY sort,id")
            .fetch_all(pool)
            .await?,
    )
}

async fn department_name(pool: &SqlitePool, id: i64) -> AppResult<String> {
    sqlx::query_scalar("SELECT name FROM depts WHERE id=? AND status=1 AND deleted_at IS NULL")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::BadRequest(format!("部门 #{id} 不存在或已禁用")))
}

/// 为列表行补充当前用户的参与状态：已参与次数、能否直接参与
async fn annotate(pool: &SqlitePool, rows: &mut [TicketItem], user: &AuthUser) -> AppResult<()> {
    if rows.is_empty() {
        return Ok(());
    }
    let mut qb = QueryBuilder::<Sqlite>::new(
        "SELECT ticket_id,action_count FROM ticket_participants WHERE user_id=",
    );
    qb.push_bind(user.user_id).push(" AND ticket_id IN (");
    push_ids(&mut qb, &rows.iter().map(|r| r.id).collect::<Vec<_>>());
    let mine: Vec<(i64, i64)> = qb.build_query_as().fetch_all(pool).await?;
    for row in rows.iter_mut() {
        let record = mine.iter().find(|(id, _)| *id == row.id).map(|(_, n)| *n);
        row.my_actions = record.unwrap_or(0);
        let in_dept = row
            .target_dept_id
            .is_some_and(|d| user.dept_ids.contains(&d))
            || assist_ids(row).iter().any(|d| user.dept_ids.contains(d));
        row.can_join = row.status == STATUS_PROCESSING
            && row.my_actions == 0
            && (sees_all(user) || in_dept || record.is_some());
    }
    Ok(())
}

/// 读取单个工单（受可见性约束），不可见视为不存在
async fn load(pool: &SqlitePool, id: i64, user: &AuthUser) -> AppResult<TicketItem> {
    let mut qb = QueryBuilder::new(ITEM_SELECT);
    qb.push(" WHERE t.deleted_at IS NULL AND t.id = ")
        .push_bind(id);
    push_visibility(&mut qb, user);
    qb.build_query_as::<TicketItem>()
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)
}

fn assist_ids(ticket: &TicketItem) -> Vec<i64> {
    ticket
        .assist_dept_ids
        .as_deref()
        .unwrap_or("")
        .split(',')
        .filter_map(|s| s.trim().parse().ok())
        .collect()
}

async fn participant_row(
    pool: &SqlitePool,
    ticket_id: i64,
    user_id: i64,
) -> AppResult<Option<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT action_count FROM ticket_participants WHERE ticket_id=? AND user_id=?",
    )
    .bind(ticket_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?)
}

/// 计算当前用户可执行的操作
async fn perms(pool: &SqlitePool, ticket: &TicketItem, user: &AuthUser) -> AppResult<TicketPerms> {
    let is_submitter = ticket.submitter_id == user.user_id;
    let participant = participant_row(pool, ticket.id, user.user_id).await?;
    let in_dept = ticket
        .target_dept_id
        .is_some_and(|d| user.dept_ids.contains(&d))
        || assist_ids(ticket).iter().any(|d| user.dept_ids.contains(d));
    let handler = sees_all(user) || in_dept || participant.is_some();
    let processing = ticket.status == STATUS_PROCESSING;
    Ok(TicketPerms {
        is_submitter,
        is_participant: participant.is_some_and(|n| n > 0),
        can_handle: handler && processing,
        can_confirm: (is_submitter || user.is_super) && ticket.status == STATUS_RESOLVED,
        can_reopen: (is_submitter || user.is_super) && ticket.status != STATUS_PROCESSING,
        can_urge: is_submitter && processing,
    })
}

pub async fn participants(pool: &SqlitePool, ticket_id: i64) -> AppResult<Vec<Participant>> {
    Ok(sqlx::query_as(
        "SELECT p.user_id,u.real_name name,p.dept_id,d.name dept_name,p.action_count,p.first_at,p.last_at \
         FROM ticket_participants p LEFT JOIN users u ON u.id=p.user_id LEFT JOIN depts d ON d.id=p.dept_id \
         WHERE p.ticket_id=? ORDER BY p.action_count=0, p.first_at",
    )
    .bind(ticket_id)
    .fetch_all(pool)
    .await?)
}

pub async fn detail(pool: &SqlitePool, id: i64, user: &AuthUser) -> AppResult<TicketDetail> {
    let ticket = load(pool, id, user).await?;
    let perms = perms(pool, &ticket, user).await?;
    let participants = participants(pool, id).await?;
    Ok(TicketDetail {
        ticket,
        participants,
        perms,
    })
}

/// 操作人代表的部门：处理部门 > 协助部门 > 主部门
fn acting_dept(ticket: &TicketItem, user: &AuthUser) -> Option<i64> {
    ticket
        .target_dept_id
        .filter(|d| user.dept_ids.contains(d))
        .or_else(|| {
            assist_ids(ticket)
                .into_iter()
                .find(|d| user.dept_ids.contains(d))
        })
        .or(user.primary_dept_id)
        .or_else(|| user.dept_ids.first().copied())
}

/// 记为参与人（首次加入或次数 +1）
async fn touch_participant(
    conn: &mut SqliteConnection,
    ticket_id: i64,
    user_id: i64,
    dept_id: Option<i64>,
) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO ticket_participants(ticket_id,user_id,dept_id,action_count,first_at,last_at) \
         VALUES(?,?,?,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) \
         ON CONFLICT(ticket_id,user_id) DO UPDATE SET action_count=action_count+1,\
         dept_id=COALESCE(ticket_participants.dept_id,excluded.dept_id),\
         first_at=CASE WHEN ticket_participants.action_count=0 THEN CURRENT_TIMESTAMP \
                       ELSE ticket_participants.first_at END,\
         last_at=CURRENT_TIMESTAMP",
    )
    .bind(ticket_id)
    .bind(user_id)
    .bind(dept_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

struct EventInput<'a> {
    action: &'a str,
    from: Option<&'a str>,
    to: Option<&'a str>,
    remark: Option<&'a str>,
    title: Option<&'a str>,
    icon: Option<&'a str>,
    color: Option<&'a str>,
}

impl<'a> EventInput<'a> {
    fn new(action: &'a str) -> Self {
        Self {
            action,
            from: None,
            to: None,
            remark: None,
            title: None,
            icon: None,
            color: None,
        }
    }
}

async fn write_event(
    conn: &mut SqliteConnection,
    ticket_id: i64,
    user: &AuthUser,
    dept_id: Option<i64>,
    e: &EventInput<'_>,
) -> AppResult<()> {
    sqlx::query(
        "INSERT INTO ticket_events(ticket_id,actor_id,actor_dept_id,action,from_value,to_value,\
         remark,title,icon,color,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)",
    )
    .bind(ticket_id)
    .bind(user.user_id)
    .bind(dept_id)
    .bind(e.action)
    .bind(e.from)
    .bind(e.to)
    .bind(e.remark)
    .bind(e.title)
    .bind(e.icon)
    .bind(e.color)
    .execute(&mut *conn)
    .await?;
    sqlx::query("UPDATE tickets SET updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(ticket_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// 实际参与过的人（不含仅被邀请）
async fn active_participants(conn: &mut SqliteConnection, ticket_id: i64) -> AppResult<Vec<i64>> {
    Ok(sqlx::query_scalar(
        "SELECT user_id FROM ticket_participants WHERE ticket_id=? AND action_count>0",
    )
    .bind(ticket_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// 发通知（去重、排除操作人）
async fn send(
    conn: &mut SqliteConnection,
    mut receivers: Vec<i64>,
    actor_id: i64,
    ticket_id: i64,
    kind: &str,
    title: &str,
    content: Option<&str>,
) -> AppResult<()> {
    receivers.sort_unstable();
    receivers.dedup();
    receivers.retain(|u| *u != actor_id);
    let link = format!("/tickets?id={ticket_id}");
    notify::notify_users(
        conn,
        &receivers,
        &notify::NewNotification {
            kind,
            title,
            content,
            link: Some(&link),
            ref_id: Some(ticket_id),
        },
    )
    .await
}

fn clean(text: Option<&str>, max: usize, label: &str) -> AppResult<Option<String>> {
    let value = text
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned);
    if value.as_ref().is_some_and(|s| s.chars().count() > max) {
        return Err(AppError::BadRequest(format!("{label}不超过 {max} 字")));
    }
    Ok(value)
}

pub fn priority_label(priority: &str) -> &'static str {
    match priority {
        "P0" => "紧急",
        "P1" => "高",
        "P2" => "中",
        _ => "低",
    }
}

// ---------------- 发起 ----------------

pub async fn create(
    pool: &SqlitePool,
    request: &CreateTicketReq,
    user: &AuthUser,
) -> AppResult<i64> {
    let title = request.title.trim();
    if title.is_empty() || title.chars().count() > 120 {
        return Err(AppError::BadRequest(
            "工单标题不能为空且不超过 120 字".into(),
        ));
    }
    let priority = request.priority.as_deref().unwrap_or("P2");
    if !["P0", "P1", "P2", "P3"].contains(&priority) {
        return Err(AppError::BadRequest("无效工单优先级".into()));
    }
    // 发起部门：默认主部门；指定时必须是本人所属部门
    let submit_dept_id = request
        .submit_dept_id
        .or(user.primary_dept_id)
        .or_else(|| user.dept_ids.first().copied())
        .ok_or_else(|| AppError::BadRequest("你还没有所属部门，请联系管理员分配".into()))?;
    if !user.is_super && !user.dept_ids.contains(&submit_dept_id) {
        return Err(AppError::Forbidden("只能以本人所属部门发起工单".into()));
    }
    let target_dept_id = request
        .target_dept_id
        .ok_or_else(|| AppError::BadRequest("请选择发给哪个部门".into()))?;
    let submit_name = department_name(pool, submit_dept_id).await?;
    let target_name = department_name(pool, target_dept_id).await?;
    let mut assist: Vec<i64> = request
        .assist_dept_ids
        .iter()
        .copied()
        .filter(|d| *d != target_dept_id)
        .collect();
    assist.sort_unstable();
    assist.dedup();
    if assist.len() > 20 {
        return Err(AppError::BadRequest("协助部门最多 20 个".into()));
    }
    let mut assist_names = Vec::new();
    for d in &assist {
        assist_names.push(department_name(pool, *d).await?);
    }
    let description = clean(request.description.as_deref(), 5000, "问题描述")?;

    let hours = match priority {
        "P0" => 2,
        "P1" => 8,
        "P2" => 24,
        _ => 72,
    };
    let deadline = (Utc::now() + Duration::hours(hours))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    let ticket_no = format!(
        "T{}",
        &Uuid::new_v4().simple().to_string()[..12].to_uppercase()
    );

    let mut tx = pool.begin().await?;
    let id = sqlx::query(
        "INSERT INTO tickets(ticket_no,title,description,category_id,priority,status,submitter_id,\
         dept_id,submit_dept_id,target_dept_id,sla_deadline,progress_label,progress_icon,progress_color,\
         progress_at,created_at,updated_at) VALUES(?,?,?,?,?,'processing',?,?,?,?,?,'待处理','clock','gray',\
         CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    )
    .bind(&ticket_no)
    .bind(title)
    .bind(&description)
    .bind(request.category_id)
    .bind(priority)
    .bind(user.user_id)
    .bind(target_dept_id)
    .bind(submit_dept_id)
    .bind(target_dept_id)
    .bind(deadline)
    .execute(&mut *tx)
    .await?
    .last_insert_rowid();
    for d in &assist {
        sqlx::query("INSERT INTO ticket_assist_depts(ticket_id,dept_id) VALUES(?,?)")
            .bind(id)
            .bind(d)
            .execute(&mut *tx)
            .await?;
    }
    let mut flow = format!("{submit_name} → {target_name}");
    if !assist_names.is_empty() {
        flow.push_str(&format!("（协助：{}）", assist_names.join("、")));
    }
    let mut e = EventInput::new("create");
    e.to = Some(&flow);
    write_event(&mut tx, id, user, Some(submit_dept_id), &e).await?;

    let content = format!("{} · {flow}", priority_label(priority));
    let target_members =
        notify::dept_member_ids(&mut tx, &[target_dept_id], Some(user.user_id)).await?;
    send(
        &mut tx,
        target_members.clone(),
        user.user_id,
        id,
        "ticket_arrived",
        &format!("新工单：{title}"),
        Some(&content),
    )
    .await?;
    let assist_members: Vec<i64> = notify::dept_member_ids(&mut tx, &assist, Some(user.user_id))
        .await?
        .into_iter()
        .filter(|u| !target_members.contains(u))
        .collect();
    send(
        &mut tx,
        assist_members,
        user.user_id,
        id,
        "ticket_assist",
        &format!("邀请协助工单：{title}"),
        Some(&content),
    )
    .await?;
    tx.commit().await?;
    Ok(id)
}

// ---------------- 处理 ----------------

const PROGRESS_ICONS: [&str; 12] = [
    "flag", "check", "clock", "tool", "message", "phone", "search", "warning", "rocket", "user",
    "file", "sync",
];
const PROGRESS_COLORS: [&str; 8] = [
    "blue", "green", "orange", "red", "purple", "gray", "cyan", "gold",
];

/// 校验可处理，返回工单与操作部门
async fn require_handler(
    pool: &SqlitePool,
    id: i64,
    user: &AuthUser,
) -> AppResult<(TicketItem, Option<i64>)> {
    let ticket = load(pool, id, user).await?;
    if ticket.status != STATUS_PROCESSING {
        return Err(AppError::BadRequest("工单不在进行中，不能处理".into()));
    }
    if !perms(pool, &ticket, user).await?.can_handle {
        return Err(AppError::Forbidden(
            "只有处理部门、协助部门成员或参与人可以处理".into(),
        ));
    }
    let dept = acting_dept(&ticket, user);
    Ok((ticket, dept))
}

/// 参与处理（接单）：可多人
pub async fn join(pool: &SqlitePool, id: i64, user: &AuthUser) -> AppResult<()> {
    let (ticket, dept) = require_handler(pool, id, user).await?;
    if participant_row(pool, id, user.user_id)
        .await?
        .is_some_and(|n| n > 0)
    {
        return Err(AppError::BadRequest("你已参与该工单".into()));
    }
    let mut tx = pool.begin().await?;
    touch_participant(&mut tx, id, user.user_id, dept).await?;
    write_event(&mut tx, id, user, dept, &EventInput::new("join")).await?;
    // 第一位参与人加入时，进展从“待处理”变为“处理中”
    sqlx::query(
        "UPDATE tickets SET progress_label='处理中',progress_icon='sync',progress_color='blue',\
         progress_at=CURRENT_TIMESTAMP WHERE id=? AND progress_label='待处理'",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    send(
        &mut tx,
        vec![ticket.submitter_id],
        user.user_id,
        id,
        "ticket_status",
        &format!("{} 已参与处理：{}", user.real_name, ticket.title),
        None,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 写进度：状态名自由填写；写进度即参与
pub async fn add_progress(
    pool: &SqlitePool,
    id: i64,
    request: &AddProgressReq,
    user: &AuthUser,
) -> AppResult<()> {
    let (ticket, dept) = require_handler(pool, id, user).await?;
    let label = request.label.trim();
    if label.is_empty() || label.chars().count() > 20 {
        return Err(AppError::BadRequest(
            "进度状态不能为空且不超过 20 字".into(),
        ));
    }
    let content = clean(request.content.as_deref(), 2000, "进度内容")?;
    let icon = request.icon.as_deref().unwrap_or("flag");
    let color = request.color.as_deref().unwrap_or("blue");
    if !PROGRESS_ICONS.contains(&icon) || !PROGRESS_COLORS.contains(&color) {
        return Err(AppError::BadRequest("无效的图标或颜色".into()));
    }
    let mut tx = pool.begin().await?;
    touch_participant(&mut tx, id, user.user_id, dept).await?;
    let mut e = EventInput::new("progress");
    e.title = Some(label);
    e.remark = content.as_deref();
    e.icon = Some(icon);
    e.color = Some(color);
    write_event(&mut tx, id, user, dept, &e).await?;
    sqlx::query(
        "UPDATE tickets SET progress_label=?,progress_icon=?,progress_color=?,progress_at=CURRENT_TIMESTAMP WHERE id=?",
    )
    .bind(label).bind(icon).bind(color).bind(id)
    .execute(&mut *tx).await?;
    let mut receivers = active_participants(&mut tx, id).await?;
    receivers.push(ticket.submitter_id);
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_status",
        &format!("工单进度「{label}」：{}", ticket.title),
        content.as_deref(),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 标记完成 → 待发起人确认
pub async fn complete(
    pool: &SqlitePool,
    id: i64,
    request: &TextReq,
    user: &AuthUser,
) -> AppResult<()> {
    let (ticket, dept) = require_handler(pool, id, user).await?;
    let content = clean(request.content.as_deref(), 2000, "完成说明")?;
    let mut tx = pool.begin().await?;
    touch_participant(&mut tx, id, user.user_id, dept).await?;
    sqlx::query(
        "UPDATE tickets SET status='resolved',resolved_at=CURRENT_TIMESTAMP,progress_label='待确认',\
         progress_icon='check',progress_color='gold',progress_at=CURRENT_TIMESTAMP WHERE id=?",
    )
    .bind(id).execute(&mut *tx).await?;
    let mut e = EventInput::new("complete");
    e.from = Some(STATUS_PROCESSING);
    e.to = Some(STATUS_RESOLVED);
    e.remark = content.as_deref();
    write_event(&mut tx, id, user, dept, &e).await?;
    send(
        &mut tx,
        vec![ticket.submitter_id],
        user.user_id,
        id,
        "ticket_status",
        &format!("工单已处理，请确认：{}", ticket.title),
        content.as_deref(),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 发起人确认完成
pub async fn confirm(
    pool: &SqlitePool,
    id: i64,
    request: &TextReq,
    user: &AuthUser,
) -> AppResult<()> {
    let ticket = load(pool, id, user).await?;
    if !perms(pool, &ticket, user).await?.can_confirm {
        return Err(AppError::Forbidden(
            "只有发起人可以在待确认时确认完成".into(),
        ));
    }
    let content = clean(request.content.as_deref(), 1000, "确认说明")?;
    let mut tx = pool.begin().await?;
    sqlx::query(
        "UPDATE tickets SET status='closed',closed_at=CURRENT_TIMESTAMP,progress_label='已完成',\
         progress_icon='check',progress_color='green',progress_at=CURRENT_TIMESTAMP WHERE id=?",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    let mut e = EventInput::new("confirm");
    e.from = Some(STATUS_RESOLVED);
    e.to = Some(STATUS_CLOSED);
    e.remark = content.as_deref();
    write_event(&mut tx, id, user, ticket.submit_dept_id, &e).await?;
    let receivers = active_participants(&mut tx, id).await?;
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_status",
        &format!("发起人已确认完成：{}", ticket.title),
        content.as_deref(),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 发起人反馈未解决 → 回到进行中（必须填写原因）
pub async fn reopen(
    pool: &SqlitePool,
    id: i64,
    request: &TextReq,
    user: &AuthUser,
) -> AppResult<()> {
    let ticket = load(pool, id, user).await?;
    if !perms(pool, &ticket, user).await?.can_reopen {
        return Err(AppError::Forbidden("只有发起人可以重新打开工单".into()));
    }
    let reason = clean(request.content.as_deref(), 1000, "原因")?
        .ok_or_else(|| AppError::BadRequest("请填写未解决的原因".into()))?;
    let mut tx = pool.begin().await?;
    sqlx::query(
        "UPDATE tickets SET status='processing',resolved_at=NULL,closed_at=NULL,progress_label='未解决',\
         progress_icon='warning',progress_color='red',progress_at=CURRENT_TIMESTAMP WHERE id=?",
    )
    .bind(id).execute(&mut *tx).await?;
    let mut e = EventInput::new("reopen");
    e.from = Some(&ticket.status);
    e.to = Some(STATUS_PROCESSING);
    e.remark = Some(&reason);
    write_event(&mut tx, id, user, ticket.submit_dept_id, &e).await?;
    let receivers = active_participants(&mut tx, id).await?;
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_status",
        &format!("发起人反馈未解决：{}", ticket.title),
        Some(&reason),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 补充说明：任何可见的人都可以留言；不算参与处理
pub async fn comment(
    pool: &SqlitePool,
    id: i64,
    request: &TextReq,
    user: &AuthUser,
) -> AppResult<()> {
    let ticket = load(pool, id, user).await?;
    let content = clean(request.content.as_deref(), 2000, "说明")?
        .ok_or_else(|| AppError::BadRequest("请填写说明内容".into()))?;
    let dept = acting_dept(&ticket, user);
    let mut tx = pool.begin().await?;
    let mut e = EventInput::new("comment");
    e.remark = Some(&content);
    write_event(&mut tx, id, user, dept, &e).await?;
    let mut receivers = active_participants(&mut tx, id).await?;
    receivers.push(ticket.submitter_id);
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_status",
        &format!("{} 补充了说明：{}", user.real_name, ticket.title),
        Some(&content),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 催办：通知参与人；没人参与时通知处理部门全员。30 分钟内只能催一次
pub async fn urge(pool: &SqlitePool, id: i64, request: &TextReq, user: &AuthUser) -> AppResult<()> {
    let ticket = load(pool, id, user).await?;
    if !perms(pool, &ticket, user).await?.can_urge {
        return Err(AppError::Forbidden("只有发起人可以在进行中催办".into()));
    }
    let recent: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM ticket_events WHERE ticket_id=? AND action='urge' \
         AND created_at >= datetime('now','-30 minutes')",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if recent > 0 {
        return Err(AppError::BadRequest("30 分钟内已催办过，请稍后再试".into()));
    }
    let content = clean(request.content.as_deref(), 500, "催办留言")?;
    let mut tx = pool.begin().await?;
    let mut e = EventInput::new("urge");
    e.remark = content.as_deref();
    write_event(&mut tx, id, user, ticket.submit_dept_id, &e).await?;
    let mut receivers = active_participants(&mut tx, id).await?;
    if receivers.is_empty() {
        if let Some(d) = ticket.target_dept_id {
            receivers = notify::dept_member_ids(&mut tx, &[d], Some(user.user_id)).await?;
        }
    }
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_urge",
        &format!(
            "催办（{}）：{}",
            priority_label(&ticket.priority),
            ticket.title
        ),
        content.as_deref(),
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// 邀请协助：部门（成员可见、可参与）和/或具体人员（加入参与人名单，待其处理）
pub async fn invite(
    pool: &SqlitePool,
    id: i64,
    request: &InviteReq,
    user: &AuthUser,
) -> AppResult<usize> {
    let (ticket, dept) = require_handler(pool, id, user).await?;
    let existing = assist_ids(&ticket);
    let mut new_depts: Vec<i64> = request
        .dept_ids
        .iter()
        .copied()
        .filter(|d| Some(*d) != ticket.target_dept_id && !existing.contains(d))
        .collect();
    new_depts.sort_unstable();
    new_depts.dedup();
    if existing.len() + new_depts.len() > 20 {
        return Err(AppError::BadRequest("协助部门最多 20 个".into()));
    }
    let mut dept_names = Vec::new();
    for d in &new_depts {
        dept_names.push(department_name(pool, *d).await?);
    }
    let current: Vec<i64> = participants(pool, id)
        .await?
        .into_iter()
        .map(|p| p.user_id)
        .collect();
    let mut new_users: Vec<i64> = request
        .user_ids
        .iter()
        .copied()
        .filter(|u| !current.contains(u) && *u != ticket.submitter_id)
        .collect();
    new_users.sort_unstable();
    new_users.dedup();
    let mut user_names = Vec::new();
    let mut user_depts = Vec::new();
    for u in &new_users {
        let row: Option<(String, Option<i64>)> = sqlx::query_as(
            "SELECT real_name,primary_dept_id FROM users WHERE id=? AND status=1 AND deleted_at IS NULL",
        )
        .bind(u).fetch_optional(pool).await?;
        let (name, primary) =
            row.ok_or_else(|| AppError::BadRequest(format!("用户 #{u} 不存在或已禁用")))?;
        user_names.push(name);
        user_depts.push(primary);
    }
    if new_depts.is_empty() && new_users.is_empty() {
        return Err(AppError::BadRequest("所选部门或人员都已在工单中".into()));
    }
    let remark = clean(request.remark.as_deref(), 500, "协助说明")?;

    let mut tx = pool.begin().await?;
    for d in &new_depts {
        sqlx::query("INSERT OR IGNORE INTO ticket_assist_depts(ticket_id,dept_id) VALUES(?,?)")
            .bind(id)
            .bind(d)
            .execute(&mut *tx)
            .await?;
    }
    // 被邀请人先以 0 次加入，真正处理后才计为参与
    for (u, d) in new_users.iter().zip(&user_depts) {
        sqlx::query(
            "INSERT OR IGNORE INTO ticket_participants(ticket_id,user_id,dept_id,action_count) VALUES(?,?,?,0)",
        )
        .bind(id).bind(u).bind(d).execute(&mut *tx).await?;
    }
    touch_participant(&mut tx, id, user.user_id, dept).await?;
    let mut parts = Vec::new();
    if !dept_names.is_empty() {
        parts.push(format!("部门：{}", dept_names.join("、")));
    }
    if !user_names.is_empty() {
        parts.push(format!("人员：{}", user_names.join("、")));
    }
    let summary = parts.join("；");
    let mut e = EventInput::new("assist_invite");
    e.to = Some(&summary);
    e.remark = remark.as_deref();
    write_event(&mut tx, id, user, dept, &e).await?;

    // 通知：新部门中此前看不到的人 + 被邀请的人
    let mut known_depts = existing.clone();
    known_depts.extend(ticket.target_dept_id);
    let known = notify::dept_member_ids(&mut tx, &known_depts, None).await?;
    let mut receivers: Vec<i64> = notify::dept_member_ids(&mut tx, &new_depts, None)
        .await?
        .into_iter()
        .filter(|u| !known.contains(u))
        .collect();
    receivers.extend(&new_users);
    let content = format!(
        "{} 邀请你协助{}",
        user.real_name,
        remark
            .as_deref()
            .map(|r| format!("：{r}"))
            .unwrap_or_default()
    );
    send(
        &mut tx,
        receivers,
        user.user_id,
        id,
        "ticket_assist",
        &format!("邀请协助工单：{}", ticket.title),
        Some(&content),
    )
    .await?;
    tx.commit().await?;
    Ok(new_depts.len() + new_users.len())
}

pub async fn events(
    pool: &SqlitePool,
    id: i64,
    user: &AuthUser,
) -> AppResult<Vec<TicketEventItem>> {
    load(pool, id, user).await?;
    Ok(sqlx::query_as(
        "SELECT e.id,e.action,e.actor_id,u.real_name actor_name,d.name actor_dept_name,e.from_value,\
         e.to_value,e.remark,e.title,e.icon,e.color,e.created_at FROM ticket_events e \
         LEFT JOIN users u ON u.id=e.actor_id LEFT JOIN depts d ON d.id=e.actor_dept_id \
         WHERE e.ticket_id=? ORDER BY e.id ASC",
    )
    .bind(id).fetch_all(pool).await?)
}

/// 邀请人员用的用户选项（登录即可查询，仅返回姓名与主部门）
pub async fn user_options(pool: &SqlitePool, keyword: Option<&str>) -> AppResult<Vec<UserOption>> {
    let like = format!("%{}%", keyword.unwrap_or("").trim());
    Ok(sqlx::query_as(
        "SELECT u.id,u.real_name name,d.name dept_name FROM users u LEFT JOIN depts d ON d.id=u.primary_dept_id \
         WHERE u.status=1 AND u.deleted_at IS NULL AND (u.real_name LIKE ? OR u.username LIKE ?) \
         ORDER BY u.real_name LIMIT 50",
    )
    .bind(&like).bind(&like).fetch_all(pool).await?)
}
