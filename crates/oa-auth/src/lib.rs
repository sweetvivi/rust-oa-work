//! oa-auth：登录、令牌、RBAC 中间件
//!
//! 依赖 oa-core 提供的 JWT 与错误类型；依赖 oa-db 提供的连接池，
//! 从 DB 里查用户 / 角色 / 权限并组装出 `AuthUser`。

pub mod auth_user;
pub mod middleware;
pub mod permission;

pub use auth_user::AuthUser;
pub use middleware::{load_auth_user, require_perm, verify_and_load};
pub use permission::{DataScope, DataScopeKind};
