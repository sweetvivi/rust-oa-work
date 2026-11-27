//! oa-core：通用基础库（配置、错误、响应、密码、JWT、加密、时间、分页）
//!
//! 只放语言层与业务无关的通用能力，不依赖任何具体框架的路由 / 中间件实现。

pub mod config;
pub mod crypto;
pub mod error;
pub mod jwt;
pub mod pagination;
pub mod password;
pub mod response;
pub mod time;

pub use error::{AppError, AppResult};
pub use response::ApiResponse;
