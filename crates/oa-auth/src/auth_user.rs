//! 登录用户上下文。中间件从 JWT 校验后加载出这份结构塞进 request extensions，
//! handler 通过 `Extension<AuthUser>` 或自定义 extractor 取用。

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::permission::{DataScope, DataScopeKind};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthUser {
    pub user_id: i64,
    pub username: String,
    pub real_name: String,
    pub primary_dept_id: Option<i64>,
    pub dept_ids: Vec<i64>,
    pub position_ids: Vec<i64>,
    pub role_codes: Vec<String>,
    /// 全部功能权限 code（并集），例如 "customer.read"
    pub permissions: HashSet<String>,
    /// 数据权限（多个角色时取"最大范围"）
    pub data_scope: DataScopeKind,
    /// 自定义数据范围附加的部门 id
    pub custom_scope_dept_ids: Vec<i64>,
    /// 当前角色数据范围实际覆盖的部门（Dept 已递归包含子部门）
    pub scope_dept_ids: Vec<i64>,
    /// 是否超管：拥有 * 权限
    pub is_super: bool,
}

impl AuthUser {
    pub fn has_perm(&self, code: &str) -> bool {
        self.is_super || self.permissions.contains(code)
    }

    /// 构造 repo 层要用的 DataScope
    pub fn scope(&self) -> DataScope {
        DataScope {
            user_id: self.user_id,
            dept_ids: self.scope_dept_ids.clone(),
            kind: self.data_scope,
        }
    }
}
