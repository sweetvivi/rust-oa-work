//! 用户模块请求 / 响应 DTO。

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use oa_auth::AuthUser;

#[derive(Debug, Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct RefreshReq {
    pub refresh_token: String,
}

#[derive(Debug, Deserialize)]
pub struct RegisterReq {
    pub username: String,
    pub password: String,
    pub real_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TokenPair {
    pub access_token: String,
    pub refresh_token: String,
    pub access_expires_in: i64,  // 秒
    pub refresh_expires_in: i64, // 秒
    pub user: AuthUser,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct UserBrief {
    pub id: i64,
    pub username: String,
    pub real_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub primary_dept_id: Option<i64>,
    pub primary_dept_name: Option<String>,
    pub role_names: Option<String>,
    pub status: i32,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserReq {
    pub username: String,
    pub password: String,
    pub real_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub primary_dept_id: Option<i64>,
    #[serde(default)]
    pub dept_ids: Vec<i64>,
    #[serde(default)]
    pub position_ids: Vec<i64>,
    #[serde(default)]
    pub role_ids: Vec<i64>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateUserReq {
    pub real_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub primary_dept_id: Option<i64>,
    pub status: Option<i32>,
    pub dept_ids: Option<Vec<i64>>,
    pub position_ids: Option<Vec<i64>>,
    pub role_ids: Option<Vec<i64>>,
    /// 若非空，则重置密码
    pub password: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct UserDetail {
    #[serde(flatten)]
    pub user: UserBrief,
    pub dept_ids: Vec<i64>,
    pub position_ids: Vec<i64>,
    pub role_ids: Vec<i64>,
}

/// 个人资料：本人可见的账号与组织信息
#[derive(Debug, Serialize)]
pub struct ProfileView {
    #[serde(flatten)]
    pub user: UserBrief,
    pub dept_names: Vec<String>,
    pub position_names: Vec<String>,
}

/// 本人可修改的字段：姓名与联系方式（部门、角色等由管理员维护）
#[derive(Debug, Deserialize)]
pub struct UpdateProfileReq {
    pub real_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
}
