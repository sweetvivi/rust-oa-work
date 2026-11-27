//! 浏览器里录入的供应商、平台、代理、充值和兑换码，改存到数据库。

use axum::{extract::Path, Json};
use oa_auth::require_perm;
use oa_core::error::{AppError, AppResult};
use oa_core::response::ApiResponse;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::middleware::{AppStateExt, CurrentUser};

const BUCKETS: &[&str] = &[
    "suppliers",
    "platforms",
    "proxies",
    "topups",
    "redeem_list",
    "redeem_meta",
    "usage_today",
    "finance_history",
    "upstream_sessions",
];

fn allow(user: &oa_auth::AuthUser, bucket: &str) -> AppResult<()> {
    match bucket {
        "suppliers" => require_perm(user, "supplier.manage"),
        "platforms" | "redeem_list" | "redeem_meta" | "usage_today" => require_perm(user, "platform.ops"),
        "finance_history" => require_perm(user, "platform.usage"),
        "topups" => require_perm(user, "supplier.topup"),
        "proxies" => {
            if user.has_perm("supplier.manage") || user.has_perm("platform.ops") {
                Ok(())
            } else {
                Err(AppError::Forbidden("缺少权限: 代理设置".into()))
            }
        }
        "upstream_sessions" => {
            if user.has_perm("supplier.manage") || user.has_perm("platform.ops") || user.has_perm("platform.usage") {
                Ok(())
            } else {
                Err(AppError::Forbidden("缺少权限: 上游登录".into()))
            }
        }
        _ => Err(AppError::BadRequest("未知的资料类别".into())),
    }
}

fn doc_id(value: &Value) -> Option<String> {
    match &value["id"] {
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

pub async fn list(
    state: AppStateExt,
    user: CurrentUser,
    Path(bucket): Path<String>,
) -> AppResult<ApiResponse<Value>> {
    allow(&user.0, &bucket)?;
    let rows: Vec<(String,)> = sqlx::query_as(
        "SELECT doc FROM desk_docs WHERE bucket=? ORDER BY sort, doc_id",
    )
    .bind(&bucket)
    .fetch_all(&state.db)
    .await?;
    let mut items = Vec::with_capacity(rows.len());
    for (doc,) in rows {
        if let Ok(value) = serde_json::from_str::<Value>(&doc) {
            items.push(value);
        }
    }
    Ok(ApiResponse::ok(json!({ "items": items })))
}

#[derive(Debug, Deserialize)]
pub struct ReplaceBody {
    pub items: Vec<Value>,
}

pub async fn replace(
    state: AppStateExt,
    user: CurrentUser,
    Path(bucket): Path<String>,
    Json(body): Json<ReplaceBody>,
) -> AppResult<ApiResponse<Value>> {
    allow(&user.0, &bucket)?;
    if !BUCKETS.contains(&bucket.as_str()) {
        return Err(AppError::BadRequest("未知的资料类别".into()));
    }
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM desk_docs WHERE bucket=?")
        .bind(&bucket)
        .execute(&mut *tx)
        .await?;
    for (index, item) in body.items.iter().enumerate() {
        let id = doc_id(item).ok_or_else(|| AppError::BadRequest("资料缺少 id".into()))?;
        let text = serde_json::to_string(item)
            .map_err(|err| AppError::BadRequest(format!("资料无法保存: {err}")))?;
        sqlx::query(
            "INSERT INTO desk_docs(bucket, doc_id, sort, doc, updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)",
        )
        .bind(&bucket)
        .bind(id)
        .bind(index as i64)
        .bind(text)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(ApiResponse::ok(json!({ "saved": body.items.len() })))
}

pub async fn upsert(
    state: AppStateExt,
    user: CurrentUser,
    Path((bucket, id)): Path<(String, String)>,
    Json(item): Json<Value>,
) -> AppResult<ApiResponse<Value>> {
    allow(&user.0, &bucket)?;
    if !BUCKETS.contains(&bucket.as_str()) {
        return Err(AppError::BadRequest("未知的资料类别".into()));
    }
    let mut doc = item;
    if doc_id(&doc).is_none() {
        if let Some(object) = doc.as_object_mut() {
            match id.parse::<i64>() {
                Ok(number) => {
                    object.insert("id".into(), Value::Number(number.into()));
                }
                Err(_) => {
                    object.insert("id".into(), Value::String(id.clone()));
                }
            }
        }
    }
    let text = serde_json::to_string(&doc)
        .map_err(|err| AppError::BadRequest(format!("资料无法保存: {err}")))?;
    sqlx::query(
        "INSERT INTO desk_docs(bucket, doc_id, sort, doc, updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP) \
         ON CONFLICT(bucket, doc_id) DO UPDATE SET doc=excluded.doc, updated_at=CURRENT_TIMESTAMP",
    )
    .bind(&bucket)
    .bind(&id)
    .bind(0_i64)
    .bind(text)
    .execute(&state.db)
    .await?;
    Ok(ApiResponse::ok(doc))
}
