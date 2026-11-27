use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
pub struct PositionItem {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub dept_id: Option<i64>,
    pub dept_name: Option<String>,
    pub sort: i32,
    pub status: i32,
    pub remark: Option<String>,
    /// 该职位绑定的角色。用户担任此职位后，这些角色的功能权限和数据范围一并生效。
    pub role_ids: Vec<i64>,
}

#[derive(Debug, sqlx::FromRow)]
pub(crate) struct PositionRow {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub dept_id: Option<i64>,
    pub dept_name: Option<String>,
    pub sort: i32,
    pub status: i32,
    pub remark: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct SavePositionReq {
    pub code: String,
    pub name: String,
    pub dept_id: Option<i64>,
    pub sort: Option<i32>,
    pub status: Option<i32>,
    pub remark: Option<String>,
    #[serde(default)]
    pub role_ids: Vec<i64>,
}
