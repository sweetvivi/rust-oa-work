//! ai_channels / ai_channel_test_logs 数据访问。

use chrono::Utc;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

use oa_core::error::AppResult;

use super::dto::{ChannelBrief, ChannelTestLog, MaintLog};

/// 渠道列表 / 详情共用的查询列（含维护人姓名与近 24h 测试统计）
const BRIEF_SELECT: &str = r#"SELECT c.id, c.name, c.type, c.category, c.status, c.base_url,
          c.group_tag, c.priority, c.weight, c.rate_multiplier, c.test_model, c.test_time,
          c.response_time_ms, CAST(c.balance AS REAL) AS balance, c.balance_updated_at,
          c.fail_count, c.owner_user_id,
          COALESCE(NULLIF(c.contact_name,''), sp.contact_name) AS contact_name,
          COALESCE(NULLIF(c.contact_phone,''), sp.contact_phone) AS contact_phone,
          COALESCE(NULLIF(c.contact_email,''), sp.contact_email) AS contact_email,
          COALESCE(NULLIF(c.contact_wechat,''), sp.contact_wechat) AS contact_wechat,
          c.remark, c.created_at, c.updated_at, c.models,
          c.supplier_id, sp.name AS supplier_name,
          (SELECT COUNT(*) FROM ai_channel_models m WHERE m.channel_id = c.id AND m.status = 1) AS model_count,
          (SELECT COUNT(*) FROM ai_channel_models m WHERE m.channel_id = c.id) AS model_total,
          ou.real_name AS owner_name, c.ops_status, c.ops_note, c.ops_updated_at, c.online_at,
          (SELECT COUNT(*) FROM ai_channel_test_logs l
            WHERE l.channel_id = c.id AND l.created_at >= datetime('now','-1 day')) AS tests_24h,
          (SELECT COUNT(*) FROM ai_channel_test_logs l
            WHERE l.channel_id = c.id AND l.success = 1
              AND l.created_at >= datetime('now','-1 day')) AS success_24h
       FROM ai_channels c LEFT JOIN users ou ON ou.id = c.owner_user_id
       LEFT JOIN ai_suppliers sp ON sp.id = c.supplier_id"#;

fn push_channel_filters(
    qb: &mut QueryBuilder<'_, Sqlite>,
    keyword: Option<&str>,
    ops_status: Option<&str>,
    supplier_id: Option<i64>,
) {
    qb.push(" WHERE c.deleted_at IS NULL");
    if let Some(sid) = supplier_id {
        qb.push(" AND c.supplier_id = ").push_bind(sid);
    }
    if let Some(kw) = keyword.map(str::trim).filter(|k| !k.is_empty()) {
        let like = format!("%{kw}%");
        qb.push(" AND (c.name LIKE ")
            .push_bind(like.clone())
            .push(" OR c.base_url LIKE ")
            .push_bind(like.clone())
            .push(" OR c.group_tag LIKE ")
            .push_bind(like)
            .push(")");
    }
    if let Some(ops) = ops_status.filter(|s| !s.is_empty()) {
        qb.push(" AND c.ops_status = ").push_bind(ops.to_owned());
    }
}

pub async fn list(
    pool: &SqlitePool,
    keyword: Option<&str>,
    ops_status: Option<&str>,
    supplier_id: Option<i64>,
    offset: u32,
    limit: u32,
) -> AppResult<(Vec<ChannelBrief>, i64)> {
    let mut qb = QueryBuilder::new(BRIEF_SELECT);
    push_channel_filters(&mut qb, keyword, ops_status, supplier_id);
    qb.push(" ORDER BY c.priority DESC, c.id DESC LIMIT ")
        .push_bind(limit as i64)
        .push(" OFFSET ")
        .push_bind(offset as i64);
    let items = qb.build_query_as::<ChannelBrief>().fetch_all(pool).await?;
    let mut count = QueryBuilder::new("SELECT COUNT(*) FROM ai_channels c");
    push_channel_filters(&mut count, keyword, ops_status, supplier_id);
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;
    Ok((items, total))
}

pub async fn get(pool: &SqlitePool, id: i64) -> AppResult<Option<ChannelBrief>> {
    let row = sqlx::query_as::<_, ChannelBrief>(&format!(
        "{BRIEF_SELECT} WHERE c.id = ? AND c.deleted_at IS NULL"
    ))
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

/// 读取 base_url / type / key_encrypted / test_model / extra_headers（探测用）。
pub async fn get_probe_ctx(
    pool: &SqlitePool,
    id: i64,
) -> AppResult<Option<(String, String, String, Option<String>, Option<String>)>> {
    // 返回 (channel_type, base_url, key_encrypted, test_model, extra_headers_json)
    let row = sqlx::query_as::<_, (String, String, String, Option<String>, Option<String>)>(
        r#"SELECT type, base_url, key_encrypted, test_model, extra_headers
           FROM ai_channels WHERE id = ? AND deleted_at IS NULL"#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn insert_channel(
    pool: &SqlitePool,
    name: &str,
    r#type: &str,
    category: &str,
    base_url: &str,
    key_enc: &str,
    group_tag: &str,
    priority: i32,
    weight: i32,
    rate_multiplier: f64,
    test_model: Option<&str>,
    models_json: &str,
    model_mapping_json: &str,
    extra_headers_json: &str,
    settings_json: &str,
    owner_user_id: Option<i64>,
    contact_name: Option<&str>,
    contact_phone: Option<&str>,
    contact_email: Option<&str>,
    contact_wechat: Option<&str>,
    remark: Option<&str>,
) -> AppResult<i64> {
    let now = Utc::now();
    let res = sqlx::query(
        r#"INSERT INTO ai_channels
        (name, type, category, status, base_url, key_encrypted, group_tag,
         priority, weight, rate_multiplier, test_model, models, model_mapping, extra_headers, settings,
         owner_user_id, contact_name, contact_phone, contact_email, contact_wechat,
         remark, created_at, updated_at)
        VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"#
    )
    .bind(name).bind(r#type).bind(category).bind(base_url).bind(key_enc).bind(group_tag)
    .bind(priority).bind(weight).bind(rate_multiplier).bind(test_model)
    .bind(models_json).bind(model_mapping_json).bind(extra_headers_json).bind(settings_json)
    .bind(owner_user_id)
    .bind(contact_name).bind(contact_phone).bind(contact_email).bind(contact_wechat)
    .bind(remark).bind(now).bind(now)
    .execute(pool).await?;
    Ok(res.last_insert_rowid())
}

pub async fn soft_delete(pool: &SqlitePool, id: i64) -> AppResult<u64> {
    let res = sqlx::query("UPDATE ai_channels SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL")
        .bind(id).execute(pool).await?;
    Ok(res.rows_affected())
}

/// 探测结果回写：更新 test_time / response_time_ms / fail_count / 状态。
pub async fn record_test_result(
    pool: &SqlitePool,
    id: i64,
    success: bool,
    latency_ms: i32,
    auto_disable_threshold: u32,
) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    if success {
        sqlx::query(
            "UPDATE ai_channels SET test_time = CURRENT_TIMESTAMP, response_time_ms = ?, fail_count = 0, \
             status = CASE WHEN status = 2 THEN 1 ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).bind(latency_ms).bind(id).execute(&mut *tx).await?;
    } else {
        sqlx::query(
            "UPDATE ai_channels SET test_time = CURRENT_TIMESTAMP, response_time_ms = ?, fail_count = fail_count + 1, \
             status = CASE WHEN fail_count + 1 >= ? THEN 2 ELSE status END, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
        ).bind(latency_ms).bind(auto_disable_threshold as i32).bind(id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn insert_test_log(
    pool: &SqlitePool,
    channel_id: i64,
    test_model: Option<&str>,
    endpoint: Option<&str>,
    success: bool,
    http_status: Option<i32>,
    latency_ms: i32,
    error: Option<&str>,
    request_snippet: Option<&str>,
    response_snippet: Option<&str>,
    tester_id: Option<i64>,
    trigger_type: &str,
) -> AppResult<i64> {
    let res = sqlx::query(
        "INSERT INTO ai_channel_test_logs \
         (channel_id, test_model, endpoint, success, http_status, latency_ms, error, \
          request_snippet, response_snippet, tester_id, trigger_type, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)",
    )
    .bind(channel_id)
    .bind(test_model)
    .bind(endpoint)
    .bind(if success { 1i32 } else { 0i32 })
    .bind(http_status)
    .bind(latency_ms)
    .bind(error)
    .bind(request_snippet)
    .bind(response_snippet)
    .bind(tester_id)
    .bind(trigger_type)
    .execute(pool)
    .await?;
    Ok(res.last_insert_rowid())
}

/// 测试日志分页；success 为 Some 时按结果过滤
pub async fn list_test_logs(
    pool: &SqlitePool,
    channel_id: i64,
    success: Option<i32>,
    offset: u32,
    limit: u32,
) -> AppResult<(Vec<ChannelTestLog>, i64)> {
    let mut qb = QueryBuilder::<Sqlite>::new(
        "SELECT l.id, l.channel_id, l.test_model, l.endpoint, l.success, l.http_status, \
         l.latency_ms, l.error, l.response_snippet, l.tester_id, u.real_name AS tester_name, \
         l.trigger_type, l.created_at FROM ai_channel_test_logs l \
         LEFT JOIN users u ON u.id = l.tester_id WHERE l.channel_id = ",
    );
    qb.push_bind(channel_id);
    if let Some(flag) = success {
        qb.push(" AND l.success = ").push_bind(flag);
    }
    qb.push(" ORDER BY l.id DESC LIMIT ")
        .push_bind(limit as i64)
        .push(" OFFSET ")
        .push_bind(offset as i64);
    let items = qb.build_query_as().fetch_all(pool).await?;

    let mut count = QueryBuilder::<Sqlite>::new(
        "SELECT COUNT(*) FROM ai_channel_test_logs WHERE channel_id = ",
    );
    count.push_bind(channel_id);
    if let Some(flag) = success {
        count.push(" AND success = ").push_bind(flag);
    }
    let total: i64 = count.build_query_scalar().fetch_one(pool).await?;
    Ok((items, total))
}

/// 写维护日志；actor_id 为 None 表示系统（如自动禁用）
pub async fn insert_maint_log(
    pool: &SqlitePool,
    channel_id: i64,
    actor_id: Option<i64>,
    action: &str,
    summary: &str,
    detail: Option<&str>,
) -> AppResult<i64> {
    let res = sqlx::query(
        "INSERT INTO ai_channel_maint_logs(channel_id,actor_id,action,summary,detail,created_at) \
         VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)",
    )
    .bind(channel_id)
    .bind(actor_id)
    .bind(action)
    .bind(summary)
    .bind(detail)
    .execute(pool)
    .await?;
    Ok(res.last_insert_rowid())
}

pub async fn list_maint_logs(
    pool: &SqlitePool,
    channel_id: i64,
    offset: u32,
    limit: u32,
) -> AppResult<(Vec<MaintLog>, i64)> {
    let items = sqlx::query_as(
        "SELECT m.id, m.channel_id, m.actor_id, u.real_name AS actor_name, m.action, m.summary, \
         m.detail, m.created_at FROM ai_channel_maint_logs m \
         LEFT JOIN users u ON u.id = m.actor_id WHERE m.channel_id = ? \
         ORDER BY m.id DESC LIMIT ? OFFSET ?",
    )
    .bind(channel_id)
    .bind(limit as i64)
    .bind(offset as i64)
    .fetch_all(pool)
    .await?;
    let total: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM ai_channel_maint_logs WHERE channel_id = ?")
            .bind(channel_id)
            .fetch_one(pool)
            .await?;
    Ok((items, total))
}

/// 更新运营状态；切到 online 时刷新上线时间。返回旧状态。
pub async fn set_ops_status(
    pool: &SqlitePool,
    id: i64,
    ops_status: &str,
    note: Option<&str>,
    actor_id: i64,
) -> AppResult<String> {
    let old: String = sqlx::query_scalar(
        "SELECT ops_status FROM ai_channels WHERE id = ? AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(oa_core::error::AppError::NotFound)?;
    sqlx::query(
        "UPDATE ai_channels SET ops_status = ?, ops_note = ?, ops_updated_by = ?, \
         ops_updated_at = CURRENT_TIMESTAMP, \
         online_at = CASE WHEN ? = 'online' AND ops_status <> 'online' \
                          THEN CURRENT_TIMESTAMP ELSE online_at END, \
         updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    )
    .bind(ops_status)
    .bind(note)
    .bind(actor_id)
    .bind(ops_status)
    .bind(id)
    .execute(pool)
    .await?;
    Ok(old)
}

pub async fn list_enabled_ids(pool: &SqlitePool) -> AppResult<Vec<i64>> {
    let rows: Vec<(i64,)> = sqlx::query_as(
        "SELECT id FROM ai_channels WHERE deleted_at IS NULL AND status IN (1,2) ORDER BY id",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(|(x,)| x).collect())
}

pub async fn update_channel(
    pool: &SqlitePool,
    id: i64,
    req: &super::dto::UpdateChannelReq,
    key_encrypted: Option<&str>,
) -> AppResult<()> {
    let models = req
        .models
        .as_ref()
        .map(|v| serde_json::to_string(v).unwrap_or_else(|_| "[]".into()));
    let mapping = req.model_mapping.as_ref().map(|v| v.to_string());
    let headers = req.extra_headers.as_ref().map(|v| v.to_string());
    let settings = req.settings.as_ref().map(|v| v.to_string());
    let result = sqlx::query(
        "UPDATE ai_channels SET name=COALESCE(?,name),type=COALESCE(?,type),\
         category=COALESCE(?,category),status=COALESCE(?,status),base_url=COALESCE(?,base_url),\
         key_encrypted=COALESCE(?,key_encrypted),group_tag=COALESCE(?,group_tag),\
         priority=COALESCE(?,priority),weight=COALESCE(?,weight),\
         rate_multiplier=COALESCE(?,rate_multiplier),test_model=COALESCE(?,test_model),\
         models=COALESCE(?,models),model_mapping=COALESCE(?,model_mapping),\
         extra_headers=COALESCE(?,extra_headers),settings=COALESCE(?,settings),\
         owner_user_id=COALESCE(?,owner_user_id),contact_name=COALESCE(?,contact_name),\
         contact_phone=COALESCE(?,contact_phone),contact_email=COALESCE(?,contact_email),\
         contact_wechat=COALESCE(?,contact_wechat),remark=COALESCE(?,remark),\
         updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL",
    )
    .bind(&req.name)
    .bind(&req.r#type)
    .bind(&req.category)
    .bind(req.status)
    .bind(&req.base_url)
    .bind(key_encrypted)
    .bind(&req.group_tag)
    .bind(req.priority)
    .bind(req.weight)
    .bind(req.rate_multiplier)
    .bind(&req.test_model)
    .bind(models)
    .bind(mapping)
    .bind(headers)
    .bind(settings)
    .bind(req.owner_user_id)
    .bind(&req.contact_name)
    .bind(&req.contact_phone)
    .bind(&req.contact_email)
    .bind(&req.contact_wechat)
    .bind(&req.remark)
    .bind(id)
    .execute(pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(oa_core::error::AppError::NotFound);
    }
    Ok(())
}
