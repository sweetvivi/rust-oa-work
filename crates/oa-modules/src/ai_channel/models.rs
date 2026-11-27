//! 渠道内模型：调用名、上游模型、模型倍率、补全倍率、启用与测试结果。

use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

use oa_core::error::{AppError, AppResult};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ChannelModel {
    pub id: i64,
    pub channel_id: i64,
    pub model_name: String,
    pub upstream_model: Option<String>,
    pub model_ratio: f64,
    pub completion_ratio: f64,
    pub status: i32,
    pub sort: i32,
    pub remark: Option<String>,
    pub test_time: Option<String>,
    pub test_success: Option<i32>,
    pub latency_ms: Option<i64>,
    pub test_error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ModelInput {
    pub model_name: String,
    pub upstream_model: Option<String>,
    #[serde(default = "one")]
    pub model_ratio: f64,
    #[serde(default = "one")]
    pub completion_ratio: f64,
    #[serde(default = "enabled")]
    pub status: i32,
    pub remark: Option<String>,
}
fn one() -> f64 {
    1.0
}
fn enabled() -> i32 {
    1
}

/// 模型变更摘要，用于维护日志
#[derive(Debug, Default)]
pub struct ModelDiff {
    pub added: Vec<String>,
    pub removed: Vec<String>,
    pub changed: Vec<String>,
}

impl ModelDiff {
    pub fn is_empty(&self) -> bool {
        self.added.is_empty() && self.removed.is_empty() && self.changed.is_empty()
    }
    pub fn summary(&self) -> String {
        let mut parts = Vec::new();
        if !self.added.is_empty() {
            parts.push(format!("新增 {} 个", self.added.len()));
        }
        if !self.removed.is_empty() {
            parts.push(format!("移除 {} 个", self.removed.len()));
        }
        if !self.changed.is_empty() {
            parts.push(format!("调整 {} 个", self.changed.len()));
        }
        format!("模型配置：{}", parts.join("，"))
    }
    pub fn detail(&self) -> String {
        let mut lines = Vec::new();
        for (label, list) in [
            ("新增", &self.added),
            ("移除", &self.removed),
            ("调整", &self.changed),
        ] {
            if !list.is_empty() {
                lines.push(format!("{label}：{}", list.join("、")));
            }
        }
        lines.join("\n")
    }
}

pub async fn list(pool: &SqlitePool, channel_id: i64) -> AppResult<Vec<ChannelModel>> {
    Ok(sqlx::query_as(
        "SELECT id,channel_id,model_name,upstream_model,model_ratio,completion_ratio,status,sort,\
         remark,test_time,test_success,latency_ms,test_error FROM ai_channel_models \
         WHERE channel_id=? ORDER BY sort,id",
    )
    .bind(channel_id)
    .fetch_all(pool)
    .await?)
}

/// 规整并校验模型输入：去空白、去重（保留首个）、倍率范围
pub fn normalize(rows: &[ModelInput]) -> AppResult<Vec<ModelInput>> {
    if rows.len() > 500 {
        return Err(AppError::BadRequest("单个渠道最多 500 个模型".into()));
    }
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let name = row.model_name.trim().to_string();
        if name.is_empty() {
            continue;
        }
        if name.chars().count() > 128 {
            return Err(AppError::BadRequest(format!("模型名过长：{name}")));
        }
        if !seen.insert(name.clone()) {
            continue;
        }
        for (label, value) in [
            ("模型倍率", row.model_ratio),
            ("补全倍率", row.completion_ratio),
        ] {
            if !value.is_finite() || !(0.0..=1000.0).contains(&value) {
                return Err(AppError::BadRequest(format!(
                    "{name} 的{label}需在 0 ~ 1000 之间"
                )));
            }
        }
        let upstream = row
            .upstream_model
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != name)
            .map(str::to_owned);
        out.push(ModelInput {
            model_name: name,
            upstream_model: upstream,
            model_ratio: row.model_ratio,
            completion_ratio: row.completion_ratio,
            status: if row.status == 0 { 0 } else { 1 },
            remark: row
                .remark
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned),
        });
    }
    Ok(out)
}

/// 整体替换模型：按名称 upsert（保留测试结果），删除不再存在的；随后同步渠道 models/model_mapping
pub async fn replace(
    pool: &SqlitePool,
    channel_id: i64,
    rows: &[ModelInput],
) -> AppResult<ModelDiff> {
    let rows = normalize(rows)?;
    let old = list(pool, channel_id).await?;
    let mut diff = ModelDiff::default();
    for row in &rows {
        match old.iter().find(|m| m.model_name == row.model_name) {
            None => diff.added.push(row.model_name.clone()),
            Some(m) => {
                if m.upstream_model != row.upstream_model
                    || (m.model_ratio - row.model_ratio).abs() > f64::EPSILON
                    || (m.completion_ratio - row.completion_ratio).abs() > f64::EPSILON
                    || m.status != row.status
                {
                    diff.changed.push(row.model_name.clone());
                }
            }
        }
    }
    for m in &old {
        if !rows.iter().any(|r| r.model_name == m.model_name) {
            diff.removed.push(m.model_name.clone());
        }
    }

    let mut tx = pool.begin().await?;
    for name in &diff.removed {
        sqlx::query("DELETE FROM ai_channel_models WHERE channel_id=? AND model_name=?")
            .bind(channel_id)
            .bind(name)
            .execute(&mut *tx)
            .await?;
    }
    for (index, row) in rows.iter().enumerate() {
        sqlx::query(
            "INSERT INTO ai_channel_models(channel_id,model_name,upstream_model,model_ratio,\
             completion_ratio,status,sort,remark) VALUES(?,?,?,?,?,?,?,?) \
             ON CONFLICT(channel_id,model_name) DO UPDATE SET upstream_model=excluded.upstream_model,\
             model_ratio=excluded.model_ratio,completion_ratio=excluded.completion_ratio,\
             status=excluded.status,sort=excluded.sort,remark=excluded.remark,\
             updated_at=CURRENT_TIMESTAMP",
        )
        .bind(channel_id)
        .bind(&row.model_name)
        .bind(&row.upstream_model)
        .bind(row.model_ratio)
        .bind(row.completion_ratio)
        .bind(row.status)
        .bind(index as i32)
        .bind(&row.remark)
        .execute(&mut *tx)
        .await?;
    }
    // 兼容字段：启用模型名数组 + 调用名→上游名映射
    sqlx::query(
        "UPDATE ai_channels SET \
         models=(SELECT COALESCE(json_group_array(model_name),'[]') FROM \
           (SELECT model_name FROM ai_channel_models WHERE channel_id=?1 AND status=1 ORDER BY sort,id)),\
         model_mapping=(SELECT COALESCE(json_group_object(model_name,upstream_model),'{}') \
           FROM ai_channel_models WHERE channel_id=?1 AND upstream_model IS NOT NULL),\
         updated_at=CURRENT_TIMESTAMP WHERE id=?1",
    )
    .bind(channel_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(diff)
}

/// 调用名 → 实际上游名（未配置映射时原样返回）
pub async fn resolve_upstream(pool: &SqlitePool, channel_id: i64, model: &str) -> String {
    sqlx::query_scalar::<_, Option<String>>(
        "SELECT upstream_model FROM ai_channel_models WHERE channel_id=? AND model_name=?",
    )
    .bind(channel_id)
    .bind(model)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .flatten()
    .unwrap_or_else(|| model.to_owned())
}

pub async fn first_enabled(pool: &SqlitePool, channel_id: i64) -> Option<String> {
    sqlx::query_scalar(
        "SELECT model_name FROM ai_channel_models WHERE channel_id=? AND status=1 ORDER BY sort,id LIMIT 1",
    )
    .bind(channel_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
}

/// 回写单个模型的最近测试结果
pub async fn record_test(
    pool: &SqlitePool,
    channel_id: i64,
    model: &str,
    success: bool,
    latency_ms: i64,
    error: Option<&str>,
) -> AppResult<()> {
    sqlx::query(
        "UPDATE ai_channel_models SET test_time=CURRENT_TIMESTAMP,test_success=?,latency_ms=?,\
         test_error=? WHERE channel_id=? AND model_name=?",
    )
    .bind(if success { 1 } else { 0 })
    .bind(latency_ms)
    .bind(error)
    .bind(channel_id)
    .bind(model)
    .execute(pool)
    .await?;
    Ok(())
}
