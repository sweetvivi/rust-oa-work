//! AI 供应商：商务主体，下挂多个渠道。

use axum::{
    extract::{Path, Query},
    Json,
};
use oa_auth::require_perm;
use oa_core::error::{AppError, AppResult};
use oa_core::pagination::Paged;
use oa_core::response::ApiResponse;
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

use crate::middleware::{AppStateExt, CurrentUser};

pub const SUPPLIER_KINDS: [&str; 4] = ["official", "proxy", "self_built", "reseller"];
pub const SUPPLIER_STATUSES: [&str; 3] = ["active", "paused", "ended"];
pub const SETTLEMENTS: [&str; 3] = ["prepaid", "postpaid", "usage"];

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct SupplierItem {
    pub id: i64,
    pub name: String,
    pub code: Option<String>,
    pub kind: String,
    pub website: Option<String>,
    pub status: String,
    pub owner_user_id: Option<i64>,
    pub owner_name: Option<String>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub settlement: Option<String>,
    pub contract_end: Option<String>,
    pub remark: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// 统计：渠道数 / 启用渠道 / 上线渠道 / 模型数（去重）/ 平均响应 / 24h 测试
    pub channel_count: i64,
    pub enabled_count: i64,
    pub online_count: i64,
    pub model_count: i64,
    pub avg_latency: Option<f64>,
    pub tests_24h: i64,
    pub success_24h: i64,
}

#[derive(Debug, Deserialize)]
pub struct SupplierQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub keyword: Option<String>,
    pub status: Option<String>,
    pub kind: Option<String>,
}
fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

#[derive(Debug, Deserialize)]
pub struct SaveSupplierReq {
    pub name: String,
    pub code: Option<String>,
    pub kind: Option<String>,
    pub website: Option<String>,
    pub status: Option<String>,
    pub owner_user_id: Option<i64>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub settlement: Option<String>,
    pub contract_end: Option<String>,
    pub remark: Option<String>,
}

const SELECT: &str = r#"SELECT s.id, s.name, s.code, s.kind, s.website, s.status, s.owner_user_id,
    u.real_name AS owner_name, s.contact_name, s.contact_phone, s.contact_email, s.contact_wechat,
    s.settlement, s.contract_end, s.remark, s.created_at, s.updated_at,
    (SELECT COUNT(*) FROM ai_channels c WHERE c.supplier_id = s.id AND c.deleted_at IS NULL) AS channel_count,
    (SELECT COUNT(*) FROM ai_channels c WHERE c.supplier_id = s.id AND c.deleted_at IS NULL AND c.status = 1) AS enabled_count,
    (SELECT COUNT(*) FROM ai_channels c WHERE c.supplier_id = s.id AND c.deleted_at IS NULL AND c.ops_status = 'online') AS online_count,
    (SELECT COUNT(DISTINCT m.model_name) FROM ai_channel_models m INNER JOIN ai_channels c ON c.id = m.channel_id
       WHERE c.supplier_id = s.id AND c.deleted_at IS NULL AND m.status = 1) AS model_count,
    (SELECT AVG(c.response_time_ms) FROM ai_channels c WHERE c.supplier_id = s.id AND c.deleted_at IS NULL
       AND c.response_time_ms > 0) AS avg_latency,
    (SELECT COUNT(*) FROM ai_channel_test_logs l INNER JOIN ai_channels c ON c.id = l.channel_id
       WHERE c.supplier_id = s.id AND c.deleted_at IS NULL AND l.created_at >= datetime('now','-1 day')) AS tests_24h,
    (SELECT COUNT(*) FROM ai_channel_test_logs l INNER JOIN ai_channels c ON c.id = l.channel_id
       WHERE c.supplier_id = s.id AND c.deleted_at IS NULL AND l.success = 1
         AND l.created_at >= datetime('now','-1 day')) AS success_24h
  FROM ai_suppliers s LEFT JOIN users u ON u.id = s.owner_user_id"#;

fn push_filters(qb: &mut QueryBuilder<'_, Sqlite>, q: &SupplierQuery) {
    qb.push(" WHERE s.deleted_at IS NULL");
    if let Some(kw) = q
        .keyword
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let like = format!("%{kw}%");
        qb.push(" AND (s.name LIKE ")
            .push_bind(like.clone())
            .push(" OR s.code LIKE ")
            .push_bind(like.clone())
            .push(" OR s.contact_name LIKE ")
            .push_bind(like)
            .push(")");
    }
    if let Some(v) = q.status.as_deref().filter(|s| !s.is_empty()) {
        qb.push(" AND s.status = ").push_bind(v.to_owned());
    }
    if let Some(v) = q.kind.as_deref().filter(|s| !s.is_empty()) {
        qb.push(" AND s.kind = ").push_bind(v.to_owned());
    }
}

pub async fn get_item(pool: &SqlitePool, id: i64) -> AppResult<SupplierItem> {
    sqlx::query_as(&format!("{SELECT} WHERE s.id = ? AND s.deleted_at IS NULL"))
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)
}

/// 供应商是否存在且未删除（渠道保存时校验）
pub async fn ensure_exists(pool: &SqlitePool, id: i64) -> AppResult<()> {
    let n: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM ai_suppliers WHERE id = ? AND deleted_at IS NULL")
            .bind(id)
            .fetch_one(pool)
            .await?;
    if n == 0 {
        return Err(AppError::BadRequest(format!("供应商 #{id} 不存在")));
    }
    Ok(())
}

fn clean(value: &Option<String>) -> Option<String> {
    value
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// 校验并规整供应商字段
fn validate(req: &SaveSupplierReq) -> AppResult<(String, String, String)> {
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 64 {
        return Err(AppError::BadRequest(
            "供应商名称不能为空且不超过 64 字".into(),
        ));
    }
    let kind = req.kind.clone().unwrap_or_else(|| "proxy".into());
    if !SUPPLIER_KINDS.contains(&kind.as_str()) {
        return Err(AppError::BadRequest("无效的供应商类型".into()));
    }
    let status = req.status.clone().unwrap_or_else(|| "active".into());
    if !SUPPLIER_STATUSES.contains(&status.as_str()) {
        return Err(AppError::BadRequest("无效的合作状态".into()));
    }
    if let Some(s) = clean(&req.settlement) {
        if !SETTLEMENTS.contains(&s.as_str()) {
            return Err(AppError::BadRequest("无效的结算方式".into()));
        }
    }
    if let Some(w) = clean(&req.website) {
        if !(w.starts_with("http://") || w.starts_with("https://")) {
            return Err(AppError::BadRequest(
                "官网需以 http:// 或 https:// 开头".into(),
            ));
        }
    }
    Ok((name.to_owned(), kind, status))
}

async fn write(pool: &SqlitePool, id: Option<i64>, req: &SaveSupplierReq) -> AppResult<i64> {
    let (name, kind, status) = validate(req)?;
    let sql = if id.is_some() {
        "UPDATE ai_suppliers SET name=?,code=?,kind=?,website=?,status=?,owner_user_id=?,\
         contact_name=?,contact_phone=?,contact_email=?,contact_wechat=?,settlement=?,\
         contract_end=?,remark=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL"
    } else {
        "INSERT INTO ai_suppliers(name,code,kind,website,status,owner_user_id,contact_name,\
         contact_phone,contact_email,contact_wechat,settlement,contract_end,remark,created_at,\
         updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
    };
    let mut q = sqlx::query(sql)
        .bind(name)
        .bind(clean(&req.code))
        .bind(kind)
        .bind(clean(&req.website))
        .bind(status)
        .bind(req.owner_user_id)
        .bind(clean(&req.contact_name))
        .bind(clean(&req.contact_phone))
        .bind(clean(&req.contact_email))
        .bind(clean(&req.contact_wechat))
        .bind(clean(&req.settlement))
        .bind(clean(&req.contract_end))
        .bind(clean(&req.remark));
    if let Some(id) = id {
        q = q.bind(id);
    }
    let res = q.execute(pool).await?;
    match id {
        Some(_) if res.rows_affected() == 0 => Err(AppError::NotFound),
        Some(id) => Ok(id),
        None => Ok(res.last_insert_rowid()),
    }
}

// ---------------- handlers ----------------

pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Query(q): Query<SupplierQuery>,
) -> AppResult<ApiResponse<Paged<SupplierItem>>> {
    require_perm(&user.0, "supplier.manage")?;
    let size = q.page_size.clamp(1, 200);
    let mut qb = QueryBuilder::new(SELECT);
    push_filters(&mut qb, &q);
    qb.push(" ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, s.id DESC LIMIT ")
        .push_bind(size as i64)
        .push(" OFFSET ")
        .push_bind((q.page.saturating_sub(1) * size) as i64);
    let items = qb.build_query_as().fetch_all(&state.db).await?;
    let mut count = QueryBuilder::new("SELECT COUNT(*) FROM ai_suppliers s");
    push_filters(&mut count, &q);
    let total: i64 = count.build_query_scalar().fetch_one(&state.db).await?;
    Ok(ApiResponse::ok(Paged {
        items,
        total,
        page: q.page,
        page_size: size,
    }))
}

pub async fn options(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<serde_json::Value>>> {
    require_perm(&user.0, "supplier.manage")?;
    let rows: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT id,name,status FROM ai_suppliers WHERE deleted_at IS NULL ORDER BY name",
    )
    .fetch_all(&state.db)
    .await?;
    Ok(ApiResponse::ok(
        rows.into_iter()
            .map(|(id, name, status)| serde_json::json!({"id":id,"name":name,"status":status}))
            .collect(),
    ))
}

pub async fn get(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<SupplierItem>> {
    require_perm(&user.0, "supplier.manage")?;
    Ok(ApiResponse::ok(get_item(&state.db, id).await?))
}

pub async fn create(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SaveSupplierReq>,
) -> AppResult<ApiResponse<SupplierItem>> {
    require_perm(&user.0, "supplier.manage")?;
    let id = write(&state.db, None, &req).await?;
    Ok(ApiResponse::ok(get_item(&state.db, id).await?))
}

pub async fn update(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
    Json(req): Json<SaveSupplierReq>,
) -> AppResult<ApiResponse<SupplierItem>> {
    require_perm(&user.0, "supplier.manage")?;
    write(&state.db, Some(id), &req).await?;
    Ok(ApiResponse::ok(get_item(&state.db, id).await?))
}

/// 仍有渠道的供应商不允许删除，避免渠道悬空
pub async fn delete(
    state: AppStateExt,
    user: CurrentUser,
    Path(id): Path<i64>,
) -> AppResult<ApiResponse<serde_json::Value>> {
    require_perm(&user.0, "supplier.manage")?;
    let item = get_item(&state.db, id).await?;
    if item.channel_count > 0 {
        return Err(AppError::BadRequest(format!(
            "该供应商下还有 {} 个渠道，请先迁移或删除渠道",
            item.channel_count
        )));
    }
    sqlx::query("UPDATE ai_suppliers SET deleted_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(id)
        .execute(&state.db)
        .await?;
    Ok(ApiResponse::ok(serde_json::json!({"deleted":1})))
}
