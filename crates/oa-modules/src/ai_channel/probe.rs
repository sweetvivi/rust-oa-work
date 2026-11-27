//! 渠道探测核心。参考 new-api 的 testChannel 思路，
//! 但 rust_oa 不做实际中转 —— 只发一个最小请求判断上游"是否活着 & 延迟"。

use std::time::Instant;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde_json::json;

use oa_core::error::AppResult;

use super::dto::TestChannelResp;

/// 探测输入：从 DB 读出的渠道核心信息 + 用户可选覆盖参数。
pub struct ProbeInput<'a> {
    pub channel_type: &'a str, // openai / anthropic / gemini / azure / custom
    pub base_url: &'a str,
    pub api_key: &'a str,
    pub model: &'a str,
    pub endpoint_hint: Option<&'a str>,
    pub stream: bool,
    pub extra_headers: Option<&'a serde_json::Value>,
}

/// 决策请求端点。返回 (path, endpoint_code)
fn decide_endpoint(channel_type: &str, model: &str, hint: Option<&str>) -> (String, &'static str) {
    let m = model.to_ascii_lowercase();

    if let Some(h) = hint {
        return match h {
            "anthropic" => ("/v1/messages".into(), "anthropic"),
            "gemini" => (
                format!("/v1beta/models/{}:generateContent", model),
                "gemini",
            ),
            "embedding" => ("/v1/embeddings".into(), "embedding"),
            "responses" => ("/v1/responses".into(), "responses"),
            _ => ("/v1/chat/completions".into(), "openai"),
        };
    }

    if m.contains("embedding")
        || m.starts_with("bge-")
        || m.starts_with("m3e")
        || m.contains("embed")
    {
        return ("/v1/embeddings".into(), "embedding");
    }
    if m.contains("codex") {
        return ("/v1/responses".into(), "responses");
    }
    match channel_type {
        "anthropic" => ("/v1/messages".into(), "anthropic"),
        "gemini" => (
            format!("/v1beta/models/{}:generateContent", model),
            "gemini",
        ),
        _ => ("/v1/chat/completions".into(), "openai"),
    }
}

fn build_body(endpoint: &str, model: &str, stream: bool) -> serde_json::Value {
    match endpoint {
        "embedding" => json!({ "model": model, "input": "hi" }),
        "anthropic" => json!({
            "model": model,
            "max_tokens": 1,
            "messages": [{"role":"user","content":"hi"}],
            "stream": stream
        }),
        "gemini" => json!({
            "contents": [{"parts":[{"text":"hi"}]}],
            "generationConfig": { "maxOutputTokens": 1 }
        }),
        "responses" => json!({
            "model": model,
            "input": "hi",
            "max_output_tokens": 16
        }),
        _ /* openai */ => json!({
            "model": model,
            "messages": [{"role":"user","content":"hi"}],
            "max_tokens": 1,
            "stream": stream
        }),
    }
}

fn build_headers(
    channel_type: &str,
    endpoint: &str,
    api_key: &str,
    extra: Option<&serde_json::Value>,
) -> HeaderMap {
    let mut h = HeaderMap::new();
    h.insert("content-type", HeaderValue::from_static("application/json"));

    match endpoint {
        "anthropic" => {
            if let Ok(v) = HeaderValue::from_str(api_key) {
                h.insert("x-api-key", v);
            }
            h.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
        }
        "gemini" => { /* key 拼到 URL，headers 里不放 */ }
        _ => {
            if let Ok(v) = HeaderValue::from_str(&format!("Bearer {api_key}")) {
                h.insert("authorization", v);
            }
        }
    }
    // Azure OpenAI 用 api-key
    if channel_type == "azure" {
        if let Ok(v) = HeaderValue::from_str(api_key) {
            h.insert("api-key", v);
        }
    }

    if let Some(serde_json::Value::Object(m)) = extra {
        for (k, v) in m {
            if let (Ok(name), Some(val)) = (
                HeaderName::from_bytes(k.as_bytes()),
                v.as_str().and_then(|s| HeaderValue::from_str(s).ok()),
            ) {
                h.insert(name, val);
            }
        }
    }
    h
}

pub async fn probe_channel<'a>(
    client: &reqwest::Client,
    input: ProbeInput<'a>,
) -> AppResult<TestChannelResp> {
    let (path, endpoint) = decide_endpoint(input.channel_type, input.model, input.endpoint_hint);
    let mut url = format!("{}{}", input.base_url.trim_end_matches('/'), path);
    if endpoint == "gemini" {
        url.push_str(&format!("?key={}", input.api_key));
    }
    let headers = build_headers(
        input.channel_type,
        endpoint,
        input.api_key,
        input.extra_headers,
    );
    let body = build_body(endpoint, input.model, input.stream);

    tracing::debug!(%url, %endpoint, model = %input.model, "probing channel");
    let started = Instant::now();
    let result = client.post(&url).headers(headers).json(&body).send().await;
    let latency_ms = started.elapsed().as_millis() as i64;

    match result {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let ok = resp.status().is_success();
            // 只读前 512 字节，避免大响应
            let body_txt = resp.text().await.unwrap_or_default();
            let snippet: String = body_txt.chars().take(512).collect();

            Ok(TestChannelResp {
                success: ok,
                http_status: Some(status),
                latency_ms,
                message: if ok {
                    "ok".into()
                } else {
                    format!("http {status}")
                },
                response_snippet: Some(snippet),
            })
        }
        Err(e) => Ok(TestChannelResp {
            success: false,
            http_status: None,
            latency_ms,
            message: format!("request failed: {e}"),
            response_snippet: None,
        }),
    }
}

/// 从 model 名称推断一个默认 test_model（当渠道未配置时用）。
pub fn fallback_test_model(channel_type: &str) -> &'static str {
    match channel_type {
        "anthropic" => "claude-3-haiku-20240307",
        "gemini" => "gemini-1.5-flash",
        _ => "gpt-3.5-turbo",
    }
}

/// 从上游拉取模型列表：OpenAI 兼容 / Azure / 自定义走 GET /v1/models，
/// Anthropic 走 /v1/models（x-api-key），Gemini 走 /v1beta/models?key=
pub async fn fetch_models(
    client: &reqwest::Client,
    channel_type: &str,
    base_url: &str,
    api_key: &str,
    extra_headers: Option<&serde_json::Value>,
) -> Result<Vec<String>, String> {
    let base = base_url.trim_end_matches('/');
    let (url, endpoint) = match channel_type {
        "anthropic" => (format!("{base}/v1/models?limit=1000"), "anthropic"),
        "gemini" => (
            format!("{base}/v1beta/models?pageSize=1000&key={api_key}"),
            "gemini",
        ),
        _ => (format!("{base}/v1/models"), "openai"),
    };
    let mut headers = build_headers(channel_type, endpoint, api_key, extra_headers);
    headers.remove("content-type");
    let resp = client
        .get(&url)
        .headers(headers)
        .send()
        .await
        .map_err(|e| format!("请求失败：{e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let snippet: String = text.chars().take(200).collect();
        return Err(format!("上游返回 HTTP {}：{snippet}", status.as_u16()));
    }
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|_| "上游返回的不是 JSON".to_string())?;
    let mut names: Vec<String> = if endpoint == "gemini" {
        value["models"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|m| m["name"].as_str())
                    .map(|n| n.trim_start_matches("models/").to_owned())
                    .collect()
            })
            .unwrap_or_default()
    } else {
        value["data"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter_map(|m| m["id"].as_str())
                    .map(str::to_owned)
                    .collect()
            })
            .unwrap_or_default()
    };
    names.sort();
    names.dedup();
    Ok(names)
}
