//! 全局共享状态。任何 handler 都可通过 `State<AppState>` 拿到。

use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

use sqlx::SqlitePool;

use oa_core::config::AppConfig;
use oa_core::crypto::AesCipher;
use oa_core::error::{AppError, AppResult};

#[derive(Clone)]
pub struct AppState {
    pub cfg: Arc<AppConfig>,
    pub db: SqlitePool,
    pub http: reqwest::Client,
    /// 用于加密渠道 API Key
    pub cipher: AesCipher,
    /// 批量渠道探测运行标记（true = 正在跑，拒绝并发触发）
    pub channel_test_running: Arc<AtomicBool>,
}

impl AppState {
    pub fn new(cfg: Arc<AppConfig>, db: SqlitePool) -> AppResult<Self> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(cfg.channel.test_timeout_secs))
            .user_agent("rust_oa/0.1 channel-probe")
            .build()
            .map_err(|e| AppError::Internal(format!("构造 reqwest client 失败: {e}")))?;
        let cipher = AesCipher::from_base64(&cfg.crypto.aes_key_b64)?;
        Ok(Self {
            cfg,
            db,
            http,
            cipher,
            channel_test_running: Arc::new(AtomicBool::new(false)),
        })
    }
}
