use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct RoleItem {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub data_scope: String,
    pub sort: i32,
    pub remark: Option<String>,
    pub permission_count: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct PermissionItem {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub group_name: String,
    pub kind: String,
    pub remark: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AssignPermissionsReq {
    pub permission_ids: Vec<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateDataScopeReq {
    pub data_scope: String,
    #[serde(default)]
    pub dept_ids: Vec<i64>,
}
