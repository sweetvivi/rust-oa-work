//! 数据权限（Data Scope）：与功能权限正交。
//! 由角色决定用户能看见的数据范围。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum DataScopeKind {
    /// 全部数据
    All,
    /// 本部门 + 子部门
    Dept,
    /// 仅本部门（不含子）
    DeptOwn,
    /// 仅本人（负责人 / 提交人 / 经办人 = 自己）
    SelfOnly,
    /// 自定义：由 role 与部门集合定义
    Custom,
}

impl DataScopeKind {
    pub fn from_code(code: &str) -> Self {
        match code {
            "all" => Self::All,
            "dept" => Self::Dept,
            "dept_own" => Self::DeptOwn,
            "self" => Self::SelfOnly,
            "custom" => Self::Custom,
            _ => Self::SelfOnly,
        }
    }
    pub fn as_code(&self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Dept => "dept",
            Self::DeptOwn => "dept_own",
            Self::SelfOnly => "self",
            Self::Custom => "custom",
        }
    }
}

/// 数据权限对象：传入 repo 层用于拼接 where 子句。
#[derive(Debug, Clone)]
pub struct DataScope {
    pub user_id: i64,
    /// 与 DataScope 相关的部门 id 集合。
    /// - Dept: 本人所在部门 + 子部门
    /// - DeptOwn: 本人所在部门
    /// - Custom: 角色定义的自定义部门集合
    pub dept_ids: Vec<i64>,
    pub kind: DataScopeKind,
}
