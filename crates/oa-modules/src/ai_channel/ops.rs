//! AI 运营：上线渠道视图 + 按部门/职位授权的可见范围。

use axum::Json;
use oa_auth::{require_perm, AuthUser};
use oa_core::error::{AppError, AppResult};
use oa_core::response::ApiResponse;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};

use crate::middleware::{AppStateExt, CurrentUser};

use super::dto::{OpsAccess, OpsChannel};
use super::repo;

/// 是否可查看 AI 运营：超管 / 功能权限 / 所属部门或职位被授权
pub async fn can_view(pool: &SqlitePool, user: &AuthUser) -> AppResult<bool> {
    if user.has_perm("platform.ops") || user.has_perm("platform.usage")
        || user.has_perm("ai_ops.manage") || user.has_perm("ai_ops.view")
    {
        return Ok(true);
    }
    if user.dept_ids.is_empty() && user.position_ids.is_empty() {
        return Ok(false);
    }
    let mut qb = QueryBuilder::<Sqlite>::new("SELECT COUNT(*) FROM ai_ops_access WHERE 1=0");
    for (kind, ids) in [("dept", &user.dept_ids), ("position", &user.position_ids)] {
        if ids.is_empty() {
            continue;
        }
        qb.push(" OR (kind = ")
            .push_bind(kind)
            .push(" AND target_id IN (");
        let mut list = qb.separated(",");
        for id in ids.iter() {
            list.push_bind(*id);
        }
        list.push_unseparated("))");
    }
    let count: i64 = qb.build_query_scalar().fetch_one(pool).await?;
    Ok(count > 0)
}

pub async fn me(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<serde_json::Value>> {
    let view = can_view(&state.db, &user.0).await?;
    Ok(ApiResponse::ok(serde_json::json!({
        "can_view": view,
        "can_manage": user.has_perm("ai_ops.manage"),
    })))
}

pub async fn channels(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<Vec<OpsChannel>>> {
    if !can_view(&state.db, &user.0).await? {
        return Err(AppError::Forbidden("无权查看 AI 运营".into()));
    }
    let (items, _) = repo::list(&state.db, None, Some("online"), None, 0, 500).await?;
    let list = items
        .into_iter()
        .map(|c| OpsChannel {
            models: c
                .models
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok())
                .unwrap_or_default(),
            id: c.id,
            name: c.name,
            supplier_name: c.supplier_name,
            r#type: c.r#type,
            category: c.category,
            status: c.status,
            group_tag: c.group_tag,
            rate_multiplier: c.rate_multiplier,
            response_time_ms: c.response_time_ms,
            test_time: c.test_time,
            fail_count: c.fail_count,
            owner_name: c.owner_name,
            contact_name: c.contact_name,
            contact_phone: c.contact_phone,
            contact_email: c.contact_email,
            contact_wechat: c.contact_wechat,
            ops_note: c.ops_note,
            online_at: c.online_at,
            tests_24h: c.tests_24h,
            success_24h: c.success_24h,
        })
        .collect();
    Ok(ApiResponse::ok(list))
}

pub async fn get_access(
    state: AppStateExt,
    user: CurrentUser,
) -> AppResult<ApiResponse<OpsAccess>> {
    require_perm(&user.0, "ai_ops.manage")?;
    let rows: Vec<(String, i64)> =
        sqlx::query_as("SELECT kind, target_id FROM ai_ops_access ORDER BY kind, target_id")
            .fetch_all(&state.db)
            .await?;
    let mut access = OpsAccess {
        dept_ids: vec![],
        position_ids: vec![],
    };
    for (kind, id) in rows {
        match kind.as_str() {
            "dept" => access.dept_ids.push(id),
            "position" => access.position_ids.push(id),
            _ => {}
        }
    }
    Ok(ApiResponse::ok(access))
}

/// 整体覆盖可见范围（事务内先清后写）
pub async fn put_access(
    state: AppStateExt,
    user: CurrentUser,
    Json(mut req): Json<OpsAccess>,
) -> AppResult<ApiResponse<OpsAccess>> {
    require_perm(&user.0, "ai_ops.manage")?;
    req.dept_ids.sort_unstable();
    req.dept_ids.dedup();
    req.position_ids.sort_unstable();
    req.position_ids.dedup();
    for (table, ids) in [("depts", &req.dept_ids), ("positions", &req.position_ids)] {
        for id in ids.iter() {
            let count: i64 = sqlx::query_scalar(&format!(
                "SELECT COUNT(*) FROM {table} WHERE id = ? AND deleted_at IS NULL"
            ))
            .bind(id)
            .fetch_one(&state.db)
            .await?;
            if count == 0 {
                return Err(AppError::BadRequest(format!("{table} #{id} 不存在")));
            }
        }
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM ai_ops_access")
        .execute(&mut *tx)
        .await?;
    for (kind, ids) in [("dept", &req.dept_ids), ("position", &req.position_ids)] {
        for id in ids.iter() {
            sqlx::query("INSERT INTO ai_ops_access(kind, target_id) VALUES(?, ?)")
                .bind(kind)
                .bind(id)
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await?;
    Ok(ApiResponse::ok(req))
}
