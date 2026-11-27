//! 全局错误类型。所有 handler 返回 `AppResult<T>`，由 `IntoResponse` 转 JSON。

use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

pub type AppResult<T> = std::result::Result<T, AppError>;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("配置错误: {0}")]
    Config(String),

    #[error("参数错误: {0}")]
    BadRequest(String),

    #[error("未认证")]
    Unauthorized,

    #[error("无权限: {0}")]
    Forbidden(String),

    #[error("未找到")]
    NotFound,

    #[error("冲突: {0}")]
    Conflict(String),

    #[error("数据库错误: {0}")]
    Db(String),

    #[error("外部服务错误: {0}")]
    External(String),

    #[error("内部错误: {0}")]
    Internal(String),
}

impl AppError {
    pub fn code(&self) -> i32 {
        match self {
            AppError::Config(_) => 500,
            AppError::BadRequest(_) => 400,
            AppError::Unauthorized => 401,
            AppError::Forbidden(_) => 403,
            AppError::NotFound => 404,
            AppError::Conflict(_) => 409,
            AppError::Db(_) => 500,
            AppError::External(_) => 502,
            AppError::Internal(_) => 500,
        }
    }

    pub fn http_status(&self) -> StatusCode {
        StatusCode::from_u16(self.code() as u16).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let code = self.code();
        let msg = self.to_string();
        // 5xx 打日志，4xx 只 debug
        if code >= 500 {
            tracing::error!(?self, "server error");
        } else {
            tracing::debug!(?self, "client error");
        }
        (
            self.http_status(),
            Json(json!({ "code": code, "msg": msg, "data": serde_json::Value::Null })),
        )
            .into_response()
    }
}

// sqlx 错误转换
impl From<sqlx::Error> for AppError {
    fn from(e: sqlx::Error) -> Self {
        match &e {
            sqlx::Error::RowNotFound => AppError::NotFound,
            _ => AppError::Db(e.to_string()),
        }
    }
}

// 通用 anyhow 转换
impl From<anyhow::Error> for AppError {
    fn from(e: anyhow::Error) -> Self {
        AppError::Internal(e.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(e: serde_json::Error) -> Self {
        AppError::BadRequest(format!("JSON 解析失败: {e}"))
    }
}

impl From<jsonwebtoken::errors::Error> for AppError {
    fn from(_: jsonwebtoken::errors::Error) -> Self {
        AppError::Unauthorized
    }
}
