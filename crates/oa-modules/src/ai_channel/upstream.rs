//! 经 SOCKS5 代发供应商探测请求。浏览器不能连 SOCKS5，由这里转发。

use std::time::{Duration, Instant};

use axum::Json;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use oa_core::error::{AppError, AppResult};
use oa_core::response::ApiResponse;

use crate::middleware::{AppStateExt, CurrentUser};

use super::ops;

const ALLOWED_PATHS: &[&str] = &[
    "/v1/models",
    "/api/pricing",
    "/api/status",
    "/api/user/login",
    "/api/user/auth/refresh",
    "/api/user/self",
    "/api/log/self/stat",
    "/api/log/stat",
    "/api/data",
    "/api/data/",
    "/api/v1/usage/stats",
    "/api/v1/auth/login",
    "/api/v1/auth/refresh",
    "/api/v1/groups",
    "/api/v1/pricing",
    "/api/v1/user/profile",
    "/api/channel",
    "/api/channel/",
    "/api/token",
    "/api/token/",
    "/api/option",
    "/api/option/",
    "/api/redemption",
    "/api/redemption/",
    "/api/redemption/search",
    "/api/v1/admin/redeem-codes",
    "/api/v1/admin/redeem-codes/generate",
    "/api/v1/admin/dashboard/trend",
    "/api/v1/admin/usage/stats",
];

#[derive(Debug, Deserialize)]
pub struct ProbeReq {
    pub base_url: String,
    pub socks5: Option<SocksIn>,
    pub method: String,
    pub path: String,
    pub headers: Option<std::collections::HashMap<String, String>>,
    pub body: Option<Value>,
}

#[derive(Debug, Deserialize)]
pub struct SocksIn {
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ProbeCookie {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Serialize)]
pub struct ProbeResp {
    pub status: u16,
    pub body: Value,
    pub cookies: Vec<ProbeCookie>,
}

struct SocksTarget {
    host: String,
    port: u16,
    username: String,
    password: String,
}

#[derive(Debug, Serialize)]
pub struct ProxyTestResp {
    pub ok: bool,
    pub latency_ms: i64,
    pub message: String,
}

pub async fn probe(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<ProbeReq>,
) -> AppResult<ApiResponse<ProbeResp>> {
    ensure_probe(&state, &user).await?;
    let resp = forward(req).await?;
    Ok(ApiResponse::ok(resp))
}

/// 经 SOCKS5 访问测试站点，确认代理能出网。
pub async fn proxy_test(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SocksIn>,
) -> AppResult<ApiResponse<ProxyTestResp>> {
    ensure_probe(&state, &user).await?;
    Ok(ApiResponse::ok(check_proxy(req).await))
}

/// 供应商管理和平台运营都能经这里访问上游。
async fn ensure_probe(state: &AppStateExt, user: &CurrentUser) -> AppResult<()> {
    if user.0.has_perm("supplier.manage") || ops::can_view(&state.db, &user.0).await? {
        return Ok(());
    }
    Err(AppError::Forbidden("缺少权限: supplier.manage".into()))
}

async fn check_proxy(raw: SocksIn) -> ProxyTestResp {
    let started = Instant::now();
    let target = match normalize_socks(raw) {
        Ok(value) => value,
        Err(err) => return ProxyTestResp { ok: false, latency_ms: 0, message: err.to_string() },
    };
    let client = match build_client(Some(&target), 12) {
        Ok(value) => value,
        Err(err) => return ProxyTestResp { ok: false, latency_ms: 0, message: err.to_string() },
    };
    let label = format!("{}:{}", target.host, target.port);
    match client.get("https://www.cloudflare.com/cdn-cgi/trace").send().await {
        Ok(resp) => {
            let status = resp.status().as_u16();
            let latency_ms = started.elapsed().as_millis() as i64;
            if status >= 500 {
                ProxyTestResp { ok: false, latency_ms, message: format!("{label} 已连通，测试站点返回 HTTP {status}") }
            } else {
                ProxyTestResp { ok: true, latency_ms, message: format!("{label} 连通") }
            }
        }
        Err(err) => ProxyTestResp {
            ok: false,
            latency_ms: started.elapsed().as_millis() as i64,
            message: friendly_transport(&err, Some(&label)),
        },
    }
}

async fn forward(req: ProbeReq) -> AppResult<ProbeResp> {
    let method = req.method.trim().to_ascii_uppercase();
    if method != "GET" && method != "POST" && method != "PUT" {
        return Err(AppError::BadRequest("只允许 GET、POST 或 PUT".into()));
    }
    let path = allowed_path(req.path.trim())?;
    let url = join_url(&req.base_url, path)?;
    let socks = match req.socks5 {
        Some(raw) => Some(normalize_socks(raw)?),
        None => None,
    };
    let proxy_label = socks
        .as_ref()
        .map(|item| format!("{}:{}", item.host, item.port));

    let client = build_client(socks.as_ref(), 30)?;

    let http_method = reqwest::Method::from_bytes(method.as_bytes())
        .map_err(|_| AppError::BadRequest("请求方法无效".into()))?;
    let mut call = client.request(http_method, &url).headers(pick_headers(req.headers));
    if method == "POST" || method == "PUT" {
        if let Some(body) = req.body {
            call = call.json(&body);
        }
    }

    tracing::info!(%url, proxy = proxy_label.as_deref().unwrap_or("direct"), "上游探测");
    let response = call.send().await.map_err(|err| {
        AppError::External(friendly_transport(&err, proxy_label.as_deref()))
    })?;
    let status = response.status().as_u16();
    let cookies = refresh_cookies(response.headers());
    let bytes = read_limited(response).await?;
    let body = if bytes.is_empty() {
        Value::Object(Default::default())
    } else {
        serde_json::from_slice(&bytes).unwrap_or_else(|_| {
            let text: String = String::from_utf8_lossy(&bytes).chars().take(500).collect();
            serde_json::json!({ "message": text })
        })
    };
    Ok(ProbeResp { status, body, cookies })
}

fn refresh_cookies(headers: &HeaderMap) -> Vec<ProbeCookie> {
    headers
        .get_all(reqwest::header::SET_COOKIE)
        .iter()
        .filter_map(|value| {
            let text = value.to_str().ok()?;
            let pair = text.split(';').next()?.trim();
            let (name, cookie_value) = pair.split_once('=')?;
            if name != "new_api_refresh" || cookie_value.is_empty() {
                return None;
            }
            Some(ProbeCookie {
                name: name.to_string(),
                value: cookie_value.to_string(),
            })
        })
        .collect()
}

async fn read_limited(mut response: reqwest::Response) -> AppResult<Vec<u8>> {
    let mut buf = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|err| {
        AppError::External(format!("读取上游响应失败：{err}"))
    })? {
        if buf.len() + chunk.len() > 1_500_000 {
            return Err(AppError::External("上游响应过大".into()));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

fn build_client(socks: Option<&SocksTarget>, timeout_secs: u64) -> AppResult<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::limited(3))
        .no_proxy();
    if let Some(target) = socks {
        let proxy = reqwest::Proxy::all(&socks_url(target)).map_err(|err| {
            AppError::BadRequest(format!("代理地址无效：{err}"))
        })?;
        builder = builder.proxy(proxy);
    }
    builder
        .build()
        .map_err(|err| AppError::Internal(format!("创建 HTTP 客户端失败：{err}")))
}

fn friendly_transport(err: &reqwest::Error, proxy: Option<&str>) -> String {
    let raw = err.to_string();
    let lower = raw.to_ascii_lowercase();
    if let Some(label) = proxy {
        if lower.contains("socks") || lower.contains("proxy") || err.is_connect() {
            return format!("SOCKS5 {label} 连接失败，请检查地址、端口和账号是否可用");
        }
    }
    if err.is_timeout() {
        return "连接上游超时".into();
    }
    if err.is_connect() {
        return format!("无法连接上游：{raw}");
    }
    format!("请求失败：{raw}")
}

fn pick_headers(headers: Option<std::collections::HashMap<String, String>>) -> HeaderMap {
    let mut map = HeaderMap::new();
    let Some(headers) = headers else { return map };
    for (key, value) in headers {
        let name = key.to_ascii_lowercase();
        if !matches!(name.as_str(), "authorization" | "content-type" | "accept" | "x-api-key" | "new-api-user" | "idempotency-key" | "cookie" | "origin") {
            continue;
        }
        if let (Ok(header_name), Ok(header_value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value.trim()),
        ) {
            if !header_value.is_empty() {
                map.insert(header_name, header_value);
            }
        }
    }
    map
}

fn allowed_path(raw: &str) -> AppResult<&str> {
    if raw.contains("..") || raw.contains(' ') || raw.contains('#') || raw.contains('\\') {
        return Err(AppError::BadRequest("这个探测路径不在允许范围内".into()));
    }
    let path = raw.split('?').next().unwrap_or(raw);
    if !ALLOWED_PATHS.contains(&path) {
        return Err(AppError::BadRequest("这个探测路径不在允许范围内".into()));
    }
    if let Some((_, query)) = raw.split_once('?') {
        let ok = query.chars().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '=' | '&' | '_' | '-' | '%' | '.'));
        if !ok {
            return Err(AppError::BadRequest("查询参数不正确".into()));
        }
    }
    Ok(raw)
}

fn join_url(base: &str, path: &str) -> AppResult<String> {
    let root = base.trim().trim_end_matches('/');
    if !(root.starts_with("http://") || root.starts_with("https://")) {
        return Err(AppError::BadRequest("基础地址需以 http:// 或 https:// 开头".into()));
    }
    if root.contains(' ') || root.contains('@') {
        return Err(AppError::BadRequest("基础地址格式不正确".into()));
    }
    let host = root
        .split("://")
        .nth(1)
        .unwrap_or_default()
        .split(['/', ':'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if matches!(host.as_str(), "localhost" | "127.0.0.1" | "0.0.0.0" | "::1" | "169.254.169.254") {
        return Err(AppError::BadRequest("不能探测本机地址".into()));
    }
    let suffix = if path.starts_with('/') { path.to_string() } else { format!("/{path}") };
    if suffix.starts_with("/v1/") && root.to_ascii_lowercase().ends_with("/v1") {
        return Ok(format!("{}{suffix}", &root[..root.len() - 3]));
    }
    Ok(format!("{root}{suffix}"))
}

fn normalize_socks(raw: SocksIn) -> AppResult<SocksTarget> {
    let host = raw.host.trim();
    if host.contains("://") {
        return parse_proxy_url(host);
    }
    if host.is_empty() || host.contains('/') || host.contains(' ') {
        return Err(AppError::BadRequest("代理主机不正确".into()));
    }
    if raw.port == 0 {
        return Err(AppError::BadRequest("代理端口不正确".into()));
    }
    Ok(SocksTarget {
        host: host.to_string(),
        port: raw.port,
        username: raw.username.unwrap_or_default().trim().to_string(),
        password: raw.password.unwrap_or_default(),
    })
}

fn parse_proxy_url(raw: &str) -> AppResult<SocksTarget> {
    let rest = raw
        .trim()
        .trim_start_matches("socks5h://")
        .trim_start_matches("socks5://")
        .trim_start_matches("socks://");
    if rest.contains("://") {
        return Err(AppError::BadRequest("只支持 socks5 代理".into()));
    }
    let (auth, hostport) = match rest.rfind('@') {
        Some(index) => (&rest[..index], &rest[index + 1..]),
        None => ("", rest),
    };
    let (host, port_text) = hostport
        .rsplit_once(':')
        .ok_or_else(|| AppError::BadRequest("代理地址缺少端口".into()))?;
    let port: u16 = port_text
        .parse()
        .map_err(|_| AppError::BadRequest("代理端口不正确".into()))?;
    if host.is_empty() || port == 0 {
        return Err(AppError::BadRequest("代理主机或端口不正确".into()));
    }
    let (username, password) = match auth.split_once(':') {
        Some((user, pass)) => (percent_decode(user), percent_decode(pass)),
        None if auth.is_empty() => (String::new(), String::new()),
        None => (percent_decode(auth), String::new()),
    };
    Ok(SocksTarget { host: host.to_string(), port, username, password })
}

fn socks_url(target: &SocksTarget) -> String {
    // socks5h：域名由代理解析，避免本机解析不到上游。
    if target.username.is_empty() {
        return format!("socks5h://{}:{}", target.host, target.port);
    }
    format!(
        "socks5h://{}:{}@{}:{}",
        percent_encode(&target.username),
        percent_encode(&target.password),
        target.host,
        target.port
    )
}

fn percent_encode(input: &str) -> String {
    let mut out = String::new();
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::new();
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(value) = u8::from_str_radix(&input[index + 1..index + 3], 16) {
                out.push(value);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_userinfo_url() {
        let parsed = parse_proxy_url("socks5://user:p%40ss@172.80.121.151:30123").unwrap();
        assert_eq!(parsed.host, "172.80.121.151");
        assert_eq!(parsed.port, 30123);
        assert_eq!(parsed.username, "user");
        assert_eq!(parsed.password, "p@ss");
        assert!(socks_url(&parsed).starts_with("socks5h://user:p%40ss@172.80.121.151:30123"));
    }
}
