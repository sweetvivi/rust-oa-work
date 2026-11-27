//! AI 渠道 DTO。JSON 字段（models/model_mapping/extra_headers/settings）在 API 层用 Value，
//! 落表时转 String 存入 JSON 列。

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// 渠道状态：1 启用，0 手动禁用，2 自动禁用，3 测试中
#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
pub struct ChannelStatus;
impl ChannelStatus {
    pub const ENABLED: i32 = 1;
    pub const DISABLED: i32 = 0;
    pub const AUTO_DISABLED: i32 = 2;
    pub const TESTING: i32 = 3;
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ChannelBrief {
    pub id: i64,
    pub name: String,
    pub r#type: String,
    pub category: String,
    pub status: i32,
    pub base_url: String,
    pub group_tag: String,
    pub priority: i32,
    pub weight: i32,
    pub rate_multiplier: f64,
    pub test_model: Option<String>,
    pub test_time: Option<DateTime<Utc>>,
    pub response_time_ms: i32,
    pub balance: f64,
    pub balance_updated_at: Option<DateTime<Utc>>,
    pub fail_count: i32,
    pub owner_user_id: Option<i64>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub remark: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    /// 支持模型 JSON 数组字符串
    pub models: Option<String>,
    pub owner_name: Option<String>,
    /// 运营状态：draft / trial / online / paused / offline
    pub ops_status: String,
    pub ops_note: Option<String>,
    pub ops_updated_at: Option<String>,
    pub online_at: Option<String>,
    /// 近 24 小时测试次数 / 成功次数
    pub tests_24h: i64,
    pub success_24h: i64,
    pub supplier_id: Option<i64>,
    pub supplier_name: Option<String>,
    /// 启用模型数 / 全部模型数
    pub model_count: i64,
    pub model_total: i64,
}

/// 渠道列表查询
#[derive(Debug, Deserialize)]
pub struct ChannelQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub keyword: Option<String>,
    pub ops_status: Option<String>,
    pub supplier_id: Option<i64>,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

impl ChannelQuery {
    pub fn limit(&self) -> u32 {
        self.page_size.clamp(1, 500)
    }
    pub fn offset(&self) -> u32 {
        self.page.saturating_sub(1) * self.limit()
    }
}

pub const OPS_STATUSES: [&str; 5] = ["draft", "trial", "online", "paused", "offline"];

pub fn ops_status_label(value: &str) -> &'static str {
    match value {
        "draft" => "待上线",
        "trial" => "试运行",
        "online" => "上线",
        "paused" => "暂停",
        "offline" => "下线",
        _ => "未知",
    }
}

#[derive(Debug, Deserialize)]
pub struct SetOpsStatusReq {
    pub ops_status: String,
    pub note: Option<String>,
}

/// AI 运营视图：不含 Base URL 与密钥
#[derive(Debug, Serialize)]
pub struct OpsChannel {
    pub id: i64,
    pub name: String,
    pub supplier_name: Option<String>,
    pub r#type: String,
    pub category: String,
    pub status: i32,
    pub group_tag: String,
    pub rate_multiplier: f64,
    pub models: Vec<String>,
    pub response_time_ms: i32,
    pub test_time: Option<DateTime<Utc>>,
    pub fail_count: i32,
    pub owner_name: Option<String>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub ops_note: Option<String>,
    pub online_at: Option<String>,
    pub tests_24h: i64,
    pub success_24h: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateChannelReq {
    pub name: String,
    pub r#type: String, // openai / anthropic / gemini / azure / custom ...
    #[serde(default = "default_category")]
    pub category: String, // proxy / official / self_built / test
    pub base_url: String,
    pub api_key: String, // 明文，服务端 AES 加密存
    #[serde(default)]
    pub group_tag: String,
    #[serde(default)]
    pub priority: i32,
    #[serde(default)]
    pub weight: i32,
    #[serde(default = "default_multiplier")]
    pub rate_multiplier: f64,
    pub test_model: Option<String>,
    /// 渠道支持的模型清单
    #[serde(default)]
    pub models: Vec<String>,
    /// { "gpt-4o": "gpt-4o-2024-08-06" } 映射
    #[serde(default)]
    pub model_mapping: serde_json::Value,
    #[serde(default)]
    pub extra_headers: serde_json::Value,
    #[serde(default)]
    pub settings: serde_json::Value,
    pub owner_user_id: Option<i64>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub remark: Option<String>,
    /// 所属供应商（必填）
    pub supplier_id: Option<i64>,
    /// 模型明细；为空时回落到 models 字符串数组
    pub model_rows: Option<Vec<super::models::ModelInput>>,
}

fn default_category() -> String {
    "proxy".into()
}
fn default_multiplier() -> f64 {
    1.0
}

#[derive(Debug, Default, Deserialize)]
pub struct UpdateChannelReq {
    pub name: Option<String>,
    pub r#type: Option<String>,
    pub category: Option<String>,
    pub status: Option<i32>,
    pub base_url: Option<String>,
    pub api_key: Option<String>, // 非空则覆盖
    pub group_tag: Option<String>,
    pub priority: Option<i32>,
    pub weight: Option<i32>,
    pub rate_multiplier: Option<f64>,
    pub test_model: Option<String>,
    pub models: Option<Vec<String>>,
    pub model_mapping: Option<serde_json::Value>,
    pub extra_headers: Option<serde_json::Value>,
    pub settings: Option<serde_json::Value>,
    pub owner_user_id: Option<i64>,
    pub contact_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub contact_wechat: Option<String>,
    pub remark: Option<String>,
    pub supplier_id: Option<i64>,
    /// 传入则整体替换渠道模型
    pub model_rows: Option<Vec<super::models::ModelInput>>,
}

/// 获取上游模型：编辑已有渠道时可不传 api_key，使用已保存的密钥
#[derive(Debug, Deserialize)]
pub struct FetchModelsReq {
    pub channel_id: Option<i64>,
    pub r#type: Option<String>,
    pub base_url: Option<String>,
    pub api_key: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ModelTestSummary {
    pub total: usize,
    pub success: usize,
    pub failed: usize,
}

#[derive(Debug, Deserialize)]
pub struct TestChannelReq {
    pub model: Option<String>,
    /// 端点类型：openai / embedding / anthropic / gemini
    pub endpoint: Option<String>,
    #[serde(default)]
    pub stream: bool,
}

#[derive(Debug, Serialize)]
pub struct TestChannelResp {
    pub success: bool,
    pub http_status: Option<u16>,
    pub latency_ms: i64,
    pub message: String,
    pub response_snippet: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ChannelTestLog {
    pub id: i64,
    pub channel_id: i64,
    pub test_model: Option<String>,
    pub endpoint: Option<String>,
    pub success: i32,
    pub http_status: Option<i32>,
    pub latency_ms: i32,
    pub error: Option<String>,
    pub response_snippet: Option<String>,
    pub tester_id: Option<i64>,
    pub tester_name: Option<String>,
    /// manual 手动 / batch 批量 / auto 定时
    pub trigger_type: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct TestLogQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    /// 1 成功 / 0 失败
    pub success: Option<i32>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct MaintLog {
    pub id: i64,
    pub channel_id: i64,
    pub actor_id: Option<i64>,
    pub actor_name: Option<String>,
    pub action: String,
    pub summary: String,
    pub detail: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct AddMaintLogReq {
    pub summary: String,
    pub detail: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OpsAccess {
    #[serde(default)]
    pub dept_ids: Vec<i64>,
    #[serde(default)]
    pub position_ids: Vec<i64>,
}
