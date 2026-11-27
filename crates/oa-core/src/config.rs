//! 应用配置。全部从环境变量加载，允许通过 `.env` 文件预置（由 shell 加载或部署脚本注入）。

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DatabaseConfig {
    pub url: String,
    pub max_conns: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtConfig {
    pub secret: String,
    pub access_ttl_secs: i64,
    pub refresh_ttl_secs: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelConfig {
    pub test_concurrency: usize,
    pub test_timeout_secs: u64,
    pub auto_disable_threshold: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CryptoConfig {
    pub aes_key_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub server: ServerConfig,
    pub database: DatabaseConfig,
    pub jwt: JwtConfig,
    pub channel: ChannelConfig,
    pub crypto: CryptoConfig,
}

fn env_or(name: &str, default: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| default.into())
}

fn env_required(name: &str) -> AppResult<String> {
    std::env::var(name).map_err(|_| AppError::Config(format!("缺少环境变量 {name}")))
}

fn env_parse<T: std::str::FromStr>(name: &str, default: T) -> T {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

impl AppConfig {
    pub fn from_env() -> AppResult<Self> {
        Ok(Self {
            server: ServerConfig {
                host: env_or("OA_SERVER_HOST", "0.0.0.0"),
                port: env_parse("OA_SERVER_PORT", 12323u16),
            },
            database: DatabaseConfig {
                url: env_required("OA_DATABASE_URL")?,
                max_conns: env_parse("OA_DB_MAX_CONNS", 20u32),
            },
            jwt: JwtConfig {
                secret: env_required("OA_JWT_SECRET")?,
                access_ttl_secs: env_parse::<i64>("OA_JWT_ACCESS_TTL_MINUTES", 120) * 60,
                refresh_ttl_secs: env_parse::<i64>("OA_JWT_REFRESH_TTL_HOURS", 720) * 3600,
            },
            channel: ChannelConfig {
                test_concurrency: env_parse("OA_CHANNEL_TEST_CONCURRENCY", 8usize),
                test_timeout_secs: env_parse("OA_CHANNEL_TEST_TIMEOUT_SECS", 15u64),
                auto_disable_threshold: env_parse("OA_CHANNEL_AUTO_DISABLE_THRESHOLD", 3u32),
            },
            crypto: CryptoConfig {
                aes_key_b64: env_required("OA_AES_KEY_B64")?,
            },
        })
    }
}
