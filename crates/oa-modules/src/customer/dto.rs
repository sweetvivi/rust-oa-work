use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct CustomerQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub keyword: Option<String>,
    pub status: Option<String>,
    pub level: Option<String>,
}
fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct CustomerItem {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub industry: Option<String>,
    pub level: String,
    pub source: Option<String>,
    pub region: Option<String>,
    pub status: String,
    pub owner_user_id: Option<i64>,
    pub owner_name: Option<String>,
    pub dept_id: Option<i64>,
    pub dept_name: Option<String>,
    pub next_follow_at: Option<String>,
    pub remark: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct SaveCustomerReq {
    pub name: String,
    pub industry: Option<String>,
    pub level: Option<String>,
    pub source: Option<String>,
    pub region: Option<String>,
    pub status: Option<String>,
    pub owner_user_id: Option<i64>,
    pub dept_id: Option<i64>,
    pub next_follow_at: Option<String>,
    pub remark: Option<String>,
}
