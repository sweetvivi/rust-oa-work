use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct DeptItem {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub parent_id: i64,
    pub sort: i32,
    pub leader_user_id: Option<i64>,
    pub leader_name: Option<String>,
    pub status: i32,
}
#[derive(Debug, Deserialize)]
pub struct SaveDeptReq {
    pub code: String,
    pub name: String,
    pub parent_id: Option<i64>,
    pub sort: Option<i32>,
    pub leader_user_id: Option<i64>,
    pub status: Option<i32>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct DeptOption {
    pub id: i64,
    pub name: String,
    pub parent_id: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct DeptUserOption {
    pub id: i64,
    pub name: String,
}
