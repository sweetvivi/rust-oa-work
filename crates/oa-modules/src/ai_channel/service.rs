//! AI 渠道业务服务：创建、更新、单探测、批量探测（异步）。

use std::sync::atomic::Ordering;
use std::sync::Arc;

use futures::stream::{FuturesUnordered, StreamExt};
use tokio::sync::Semaphore;

use oa_core::error::{AppError, AppResult};

use crate::state::AppState;

use super::dto::{
    ops_status_label, ChannelBrief, CreateChannelReq, SetOpsStatusReq, TestChannelReq,
    TestChannelResp, UpdateChannelReq, OPS_STATUSES,
};
use super::models::{self, ModelInput};
use super::probe::{fallback_test_model, probe_channel, ProbeInput};
use super::{repo, supplier};

fn validate_multiplier(value: f64) -> AppResult<()> {
    if !value.is_finite() || !(0.0..=1000.0).contains(&value) {
        return Err(AppError::BadRequest("渠道倍率需在 0 ~ 1000 之间".into()));
    }
    Ok(())
}
use crate::notification::repo as notify;

pub async fn create_channel(
    state: &AppState,
    req: CreateChannelReq,
    actor_id: i64,
) -> AppResult<i64> {
    if req.name.trim().is_empty() || req.base_url.trim().is_empty() || req.api_key.trim().is_empty()
    {
        return Err(AppError::BadRequest(
            "名称、Base URL、API Key 不可为空".into(),
        ));
    }
    let supplier_id = req
        .supplier_id
        .ok_or_else(|| AppError::BadRequest("请选择所属供应商".into()))?;
    supplier::ensure_exists(&state.db, supplier_id).await?;
    validate_multiplier(req.rate_multiplier)?;
    // 模型明细优先；否则由 models 字符串数组生成默认行
    let model_rows: Vec<ModelInput> = req.model_rows.clone().unwrap_or_else(|| {
        req.models
            .iter()
            .map(|name| ModelInput {
                model_name: name.clone(),
                upstream_model: None,
                model_ratio: 1.0,
                completion_ratio: 1.0,
                status: 1,
                remark: None,
            })
            .collect()
    });
    let normalized = models::normalize(&model_rows)?;
    let key_enc = state.cipher.encrypt(req.api_key.trim())?;
    let models_json = serde_json::to_string(&req.models).unwrap_or_else(|_| "[]".into());
    let model_mapping_json = if req.model_mapping.is_null() {
        "{}".into()
    } else {
        req.model_mapping.to_string()
    };
    let extra_headers_json = if req.extra_headers.is_null() {
        "{}".into()
    } else {
        req.extra_headers.to_string()
    };
    let settings_json = if req.settings.is_null() {
        "{}".into()
    } else {
        req.settings.to_string()
    };
    let group_tag = if req.group_tag.is_empty() {
        "default".into()
    } else {
        req.group_tag
    };

    let id = repo::insert_channel(
        &state.db,
        req.name.trim(),
        req.r#type.trim(),
        req.category.trim(),
        req.base_url.trim(),
        &key_enc,
        &group_tag,
        req.priority,
        req.weight,
        req.rate_multiplier,
        req.test_model.as_deref(),
        &models_json,
        &model_mapping_json,
        &extra_headers_json,
        &settings_json,
        req.owner_user_id,
        req.contact_name.as_deref(),
        req.contact_phone.as_deref(),
        req.contact_email.as_deref(),
        req.contact_wechat.as_deref(),
        req.remark.as_deref(),
    )
    .await?;
    sqlx::query("UPDATE ai_channels SET supplier_id=? WHERE id=?")
        .bind(supplier_id)
        .bind(id)
        .execute(&state.db)
        .await?;
    models::replace(&state.db, id, &normalized).await?;
    let detail = format!(
        "类型 {} · 分类 {} · 倍率 {}× · 模型 {} 个",
        req.r#type,
        req.category,
        req.rate_multiplier,
        normalized.len()
    );
    repo::insert_maint_log(
        &state.db,
        id,
        Some(actor_id),
        "create",
        "创建渠道",
        Some(&detail),
    )
    .await?;
    Ok(id)
}

async fn channel_status(state: &AppState, id: i64) -> Option<i32> {
    sqlx::query_scalar("SELECT status FROM ai_channels WHERE id = ?")
        .bind(id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
}

/// tester_id：测试人（None 为系统）；trigger_type：manual / batch / auto
pub async fn test_channel(
    state: &AppState,
    channel_id: i64,
    req: TestChannelReq,
    tester_id: Option<i64>,
    trigger_type: &str,
) -> AppResult<TestChannelResp> {
    let ctx = repo::get_probe_ctx(&state.db, channel_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let (channel_type, base_url, key_enc, default_model, extra_headers_json) = ctx;
    let api_key = state.cipher.decrypt(&key_enc)?;
    // 默认模型：渠道测试模型 → 第一个启用模型 → 按类型兜底
    let default_model = match default_model.filter(|s| !s.trim().is_empty()) {
        Some(m) => m,
        None => models::first_enabled(&state.db, channel_id)
            .await
            .unwrap_or_else(|| fallback_test_model(&channel_type).to_owned()),
    };
    let requested = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    // 指定了非默认模型 → 只记模型级结果，不影响渠道状态
    let model_level = requested.is_some_and(|m| m != default_model);
    let model = requested.unwrap_or(&default_model).to_string();
    let upstream = models::resolve_upstream(&state.db, channel_id, &model).await;
    let extra_headers: Option<serde_json::Value> = extra_headers_json
        .as_deref()
        .and_then(|s| serde_json::from_str(s).ok());

    let input = ProbeInput {
        channel_type: &channel_type,
        base_url: &base_url,
        api_key: &api_key,
        model: &upstream,
        endpoint_hint: req.endpoint.as_deref(),
        stream: req.stream,
        extra_headers: extra_headers.as_ref(),
    };
    let resp = probe_channel(&state.http, input).await?;

    // 写日志 + 更新渠道
    let _ = repo::insert_test_log(
        &state.db,
        channel_id,
        Some(&model),
        req.endpoint.as_deref(),
        resp.success,
        resp.http_status.map(|s| s as i32),
        resp.latency_ms as i32,
        if resp.success {
            None
        } else {
            Some(resp.message.as_str())
        },
        None,
        resp.response_snippet.as_deref(),
        tester_id,
        trigger_type,
    )
    .await;
    let _ = models::record_test(
        &state.db,
        channel_id,
        &model,
        resp.success,
        resp.latency_ms,
        (!resp.success).then_some(resp.message.as_str()),
    )
    .await;
    if model_level {
        return Ok(resp);
    }
    let before = channel_status(state, channel_id).await;
    let _ = repo::record_test_result(
        &state.db,
        channel_id,
        resp.success,
        resp.latency_ms as i32,
        state.cfg.channel.auto_disable_threshold,
    )
    .await;
    // 自动禁用 / 自动恢复写入维护日志（系统操作）
    let after = channel_status(state, channel_id).await;
    if before != after {
        let (action, summary) = match after {
            Some(2) => ("auto_disable", "连续探测失败，系统自动禁用"),
            Some(1) => ("auto_enable", "探测恢复正常，系统自动启用"),
            _ => ("status", "探测后状态变化"),
        };
        let _ = repo::insert_maint_log(
            &state.db,
            channel_id,
            None,
            action,
            summary,
            Some(&resp.message),
        )
        .await;
    }
    Ok(resp)
}

/// 触发批量探测（异步）。若已有任务在跑，返回 Conflict。
pub async fn test_all(state: &AppState, tester_id: i64) -> AppResult<usize> {
    // 单进程内并发锁；跨进程可扩展为 Redis SET NX
    if state
        .channel_test_running
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Relaxed)
        .is_err()
    {
        return Err(AppError::Conflict("批量探测正在进行中".into()));
    }

    let ids = repo::list_enabled_ids(&state.db).await?;
    let count = ids.len();
    let state_cloned = state.clone();
    tokio::spawn(async move {
        run_test_all(state_cloned, ids, tester_id).await;
    });
    Ok(count)
}

async fn run_test_all(state: AppState, ids: Vec<i64>, tester_id: i64) {
    let sem = Arc::new(Semaphore::new(state.cfg.channel.test_concurrency));
    let mut futs = FuturesUnordered::new();
    for id in ids {
        let permit = sem.clone().acquire_owned().await.unwrap();
        let st = state.clone();
        futs.push(tokio::spawn(async move {
            let _p = permit;
            let _ = test_channel(
                &st,
                id,
                TestChannelReq {
                    model: None,
                    endpoint: None,
                    stream: false,
                },
                Some(tester_id),
                "batch",
            )
            .await;
        }));
    }
    while let Some(_) = futs.next().await {}
    state.channel_test_running.store(false, Ordering::Release);
    tracing::info!("batch channel test finished");
}

/// 按字段更新渠道；API Key 仅在传入非空值时重新加密覆盖。
pub async fn update_channel(
    state: &AppState,
    id: i64,
    req: UpdateChannelReq,
    actor_id: i64,
) -> AppResult<()> {
    let old = repo::get(&state.db, id).await?.ok_or(AppError::NotFound)?;
    let encrypted = match req
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        Some(key) => Some(state.cipher.encrypt(key)?),
        None => None,
    };
    // 先校验再落库，避免部分写入
    if let Some(v) = req.rate_multiplier {
        validate_multiplier(v)?;
    }
    if let Some(sid) = req.supplier_id {
        supplier::ensure_exists(&state.db, sid).await?;
    }
    let model_rows = req
        .model_rows
        .as_deref()
        .map(models::normalize)
        .transpose()?;
    repo::update_channel(&state.db, id, &req, encrypted.as_deref()).await?;

    if let Some(sid) = req.supplier_id.filter(|sid| Some(*sid) != old.supplier_id) {
        sqlx::query("UPDATE ai_channels SET supplier_id=? WHERE id=?")
            .bind(sid)
            .bind(id)
            .execute(&state.db)
            .await?;
        let name: Option<String> = sqlx::query_scalar("SELECT name FROM ai_suppliers WHERE id=?")
            .bind(sid)
            .fetch_optional(&state.db)
            .await?;
        let summary = format!(
            "更换供应商：{} → {}",
            old.supplier_name.as_deref().unwrap_or("未分配"),
            name.as_deref().unwrap_or("—")
        );
        repo::insert_maint_log(&state.db, id, Some(actor_id), "update", &summary, None).await?;
    }
    if let Some(rows) = model_rows {
        let diff = models::replace(&state.db, id, &rows).await?;
        if !diff.is_empty() {
            repo::insert_maint_log(
                &state.db,
                id,
                Some(actor_id),
                "models",
                &diff.summary(),
                Some(&diff.detail()),
            )
            .await?;
        }
    }

    // 维护日志：区分启停 / 换密钥 / 普通编辑
    if encrypted.is_some() {
        repo::insert_maint_log(
            &state.db,
            id,
            Some(actor_id),
            "key_rotate",
            "更换 API Key",
            None,
        )
        .await?;
    }
    let changes = diff_fields(&old, &req);
    let status_changed = req.status.is_some_and(|s| s != old.status);
    if status_changed && changes.len() == 1 {
        let enabled = req.status == Some(1);
        repo::insert_maint_log(
            &state.db,
            id,
            Some(actor_id),
            if enabled { "enable" } else { "disable" },
            if enabled {
                "启用渠道"
            } else {
                "停用渠道"
            },
            None,
        )
        .await?;
    } else if !changes.is_empty() {
        let summary = format!(
            "编辑渠道：{}",
            changes
                .iter()
                .map(|(label, _)| *label)
                .collect::<Vec<_>>()
                .join("、")
        );
        let detail = changes
            .iter()
            .map(|(label, text)| format!("{label}：{text}"))
            .collect::<Vec<_>>()
            .join("\n");
        repo::insert_maint_log(
            &state.db,
            id,
            Some(actor_id),
            "update",
            &summary,
            Some(&detail),
        )
        .await?;
    }
    Ok(())
}

fn show<T: ToString>(value: Option<T>) -> String {
    value
        .map(|v| v.to_string())
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "空".into())
}

/// 对比变更字段，返回 (字段名, "旧 → 新")
fn diff_fields(old: &ChannelBrief, req: &UpdateChannelReq) -> Vec<(&'static str, String)> {
    let mut out = Vec::new();
    let mut text = |label: &'static str, before: Option<String>, after: &Option<String>| {
        if let Some(new) = after {
            if before.as_deref().unwrap_or("") != new.as_str() {
                out.push((label, format!("{} → {}", show(before), show(Some(new)))));
            }
        }
    };
    text("名称", Some(old.name.clone()), &req.name);
    text("类型", Some(old.r#type.clone()), &req.r#type);
    text("分类", Some(old.category.clone()), &req.category);
    text("Base URL", Some(old.base_url.clone()), &req.base_url);
    text("分组", Some(old.group_tag.clone()), &req.group_tag);
    text("测试模型", old.test_model.clone(), &req.test_model);
    text("联系人", old.contact_name.clone(), &req.contact_name);
    text("电话", old.contact_phone.clone(), &req.contact_phone);
    text("邮箱", old.contact_email.clone(), &req.contact_email);
    text("微信", old.contact_wechat.clone(), &req.contact_wechat);
    text("备注", old.remark.clone(), &req.remark);
    if let Some(v) = req.status.filter(|v| *v != old.status) {
        out.push(("状态", format!("{} → {v}", old.status)));
    }
    if let Some(v) = req.priority.filter(|v| *v != old.priority) {
        out.push(("优先级", format!("{} → {v}", old.priority)));
    }
    if let Some(v) = req.weight.filter(|v| *v != old.weight) {
        out.push(("权重", format!("{} → {v}", old.weight)));
    }
    if let Some(v) = req
        .rate_multiplier
        .filter(|v| (*v - old.rate_multiplier).abs() > f64::EPSILON)
    {
        out.push(("倍率", format!("{}× → {v}×", old.rate_multiplier)));
    }
    if let Some(v) = req.owner_user_id.filter(|v| Some(*v) != old.owner_user_id) {
        out.push(("维护人", format!("{} → #{v}", show(old.owner_name.clone()))));
    }
    if let Some(models) = &req.models {
        let before: Vec<String> = old
            .models
            .as_deref()
            .and_then(|s| serde_json::from_str(s).ok())
            .unwrap_or_default();
        if &before != models {
            out.push(("模型", format!("{} 个 → {} 个", before.len(), models.len())));
        }
    }
    out
}

pub async fn delete_channel(state: &AppState, id: i64, actor_id: i64) -> AppResult<u64> {
    let n = repo::soft_delete(&state.db, id).await?;
    if n > 0 {
        repo::insert_maint_log(&state.db, id, Some(actor_id), "delete", "删除渠道", None).await?;
    }
    Ok(n)
}

/// 设置运营状态，写维护日志并通知维护人
pub async fn set_ops_status(
    state: &AppState,
    id: i64,
    req: SetOpsStatusReq,
    actor_id: i64,
) -> AppResult<()> {
    if !OPS_STATUSES.contains(&req.ops_status.as_str()) {
        return Err(AppError::BadRequest("无效的运营状态".into()));
    }
    let note = req.note.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let old = repo::set_ops_status(&state.db, id, &req.ops_status, note, actor_id).await?;
    if old == req.ops_status {
        return Ok(());
    }
    let summary = format!(
        "运营状态：{} → {}",
        ops_status_label(&old),
        ops_status_label(&req.ops_status)
    );
    repo::insert_maint_log(&state.db, id, Some(actor_id), "ops_status", &summary, note).await?;

    let channel = repo::get(&state.db, id).await?;
    if let Some(owner) = channel
        .as_ref()
        .and_then(|c| c.owner_user_id)
        .filter(|uid| *uid != actor_id)
    {
        let title = format!("渠道「{}」{summary}", channel.as_ref().unwrap().name);
        let mut conn = state.db.acquire().await?;
        notify::notify_users(
            &mut conn,
            &[owner],
            &notify::NewNotification {
                kind: "ai_ops",
                title: &title,
                content: note,
                link: Some("/ai/channels"),
                ref_id: Some(id),
            },
        )
        .await?;
    }
    Ok(())
}

/// 测试渠道内全部启用模型（并发 4），只回写模型级结果
pub async fn test_models(
    state: &AppState,
    channel_id: i64,
    tester_id: i64,
) -> AppResult<super::dto::ModelTestSummary> {
    let names: Vec<String> = models::list(&state.db, channel_id)
        .await?
        .into_iter()
        .filter(|m| m.status == 1)
        .map(|m| m.model_name)
        .collect();
    if names.is_empty() {
        return Err(AppError::BadRequest("该渠道没有启用的模型".into()));
    }
    let sem = Arc::new(Semaphore::new(4));
    let mut futs = FuturesUnordered::new();
    for name in names.clone() {
        let permit = sem.clone().acquire_owned().await.unwrap();
        let st = state.clone();
        futs.push(tokio::spawn(async move {
            let _p = permit;
            test_channel(
                &st,
                channel_id,
                TestChannelReq {
                    model: Some(name),
                    endpoint: None,
                    stream: false,
                },
                Some(tester_id),
                "batch",
            )
            .await
            .map(|r| r.success)
            .unwrap_or(false)
        }));
    }
    let mut success = 0;
    while let Some(result) = futs.next().await {
        if result.unwrap_or(false) {
            success += 1;
        }
    }
    Ok(super::dto::ModelTestSummary {
        total: names.len(),
        success,
        failed: names.len() - success,
    })
}

/// 获取上游模型列表；未传 api_key 时使用已保存渠道的密钥与地址
pub async fn fetch_models(
    state: &AppState,
    req: super::dto::FetchModelsReq,
) -> AppResult<Vec<String>> {
    let stored = match req.channel_id {
        Some(id) => Some(
            repo::get_probe_ctx(&state.db, id)
                .await?
                .ok_or(AppError::NotFound)?,
        ),
        None => None,
    };
    let pick = |v: &Option<String>| {
        v.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
    };
    let channel_type = pick(&req.r#type)
        .or_else(|| stored.as_ref().map(|s| s.0.clone()))
        .unwrap_or_else(|| "openai".into());
    let base_url = pick(&req.base_url)
        .or_else(|| stored.as_ref().map(|s| s.1.clone()))
        .ok_or_else(|| AppError::BadRequest("请先填写 Base URL".into()))?;
    if !(base_url.starts_with("http://") || base_url.starts_with("https://")) {
        return Err(AppError::BadRequest(
            "Base URL 需以 http:// 或 https:// 开头".into(),
        ));
    }
    let api_key = match pick(&req.api_key) {
        Some(k) => k,
        None => {
            let enc = stored
                .as_ref()
                .map(|s| s.2.clone())
                .ok_or_else(|| AppError::BadRequest("请先填写 API Key".into()))?;
            state.cipher.decrypt(&enc)?
        }
    };
    let headers: Option<serde_json::Value> = stored
        .as_ref()
        .and_then(|s| s.4.as_deref())
        .and_then(|s| serde_json::from_str(s).ok());
    super::probe::fetch_models(
        &state.http,
        &channel_type,
        &base_url,
        &api_key,
        headers.as_ref(),
    )
    .await
    .map_err(AppError::BadRequest)
}
