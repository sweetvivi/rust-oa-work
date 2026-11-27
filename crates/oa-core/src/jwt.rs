//! JWT 签发与校验（HS256）。access token 与 refresh token 用同一 secret，
//! 通过 `typ` 字段区分，避免拿 refresh 直接访问业务接口。

use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Claims {
    pub sub: i64,     // user_id
    pub exp: i64,     // 过期时间戳（秒）
    pub iat: i64,     // 签发时间戳（秒）
    pub typ: String,  // "access" | "refresh"
    pub name: String, // username（便于日志）
}

pub fn issue(
    secret: &str,
    user_id: i64,
    name: &str,
    ttl_secs: i64,
    typ: &str,
) -> AppResult<String> {
    let now = chrono::Utc::now().timestamp();
    let claims = Claims {
        sub: user_id,
        exp: now + ttl_secs,
        iat: now,
        typ: typ.into(),
        name: name.into(),
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT encode 失败: {e}")))
}

pub fn verify(secret: &str, token: &str, expected_typ: &str) -> AppResult<Claims> {
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )
    .map_err(|_| AppError::Unauthorized)?;
    if data.claims.typ != expected_typ {
        return Err(AppError::Unauthorized);
    }
    Ok(data.claims)
}
