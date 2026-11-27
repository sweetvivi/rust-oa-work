//! AES-256-GCM 对称加密，用于加密渠道 API Key。
//! 密钥来自配置 `OA_AES_KEY_B64`（32 字节 base64 编码）。

use aes_gcm::aead::{Aead, KeyInit, OsRng};
use aes_gcm::{AeadCore, Aes256Gcm, Key, Nonce};
use base64::{engine::general_purpose::STANDARD as B64, Engine};

use crate::error::{AppError, AppResult};

#[derive(Clone)]
pub struct AesCipher {
    key: [u8; 32],
}

impl AesCipher {
    pub fn from_base64(key_b64: &str) -> AppResult<Self> {
        let raw = B64
            .decode(key_b64.trim())
            .map_err(|e| AppError::Config(format!("AES key base64 解码失败: {e}")))?;
        if raw.len() != 32 {
            return Err(AppError::Config(format!(
                "AES key 长度错误，期望 32 字节实际 {}",
                raw.len()
            )));
        }
        let mut key = [0u8; 32];
        key.copy_from_slice(&raw);
        Ok(Self { key })
    }

    /// 加密：返回 `base64(nonce||ciphertext)`
    pub fn encrypt(&self, plaintext: &str) -> AppResult<String> {
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&self.key));
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let ct = cipher
            .encrypt(&nonce, plaintext.as_bytes())
            .map_err(|e| AppError::Internal(format!("AES 加密失败: {e}")))?;
        let mut buf = Vec::with_capacity(nonce.len() + ct.len());
        buf.extend_from_slice(&nonce);
        buf.extend_from_slice(&ct);
        Ok(B64.encode(&buf))
    }

    /// 解密：入参为 `base64(nonce||ciphertext)`
    pub fn decrypt(&self, cipher_b64: &str) -> AppResult<String> {
        let raw = B64
            .decode(cipher_b64.trim())
            .map_err(|e| AppError::Internal(format!("AES 密文 base64 解码失败: {e}")))?;
        if raw.len() < 13 {
            return Err(AppError::Internal("AES 密文过短".into()));
        }
        let (nonce_bytes, ct) = raw.split_at(12);
        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&self.key));
        let nonce = Nonce::from_slice(nonce_bytes);
        let plain = cipher
            .decrypt(nonce, ct)
            .map_err(|e| AppError::Internal(format!("AES 解密失败: {e}")))?;
        String::from_utf8(plain)
            .map_err(|e| AppError::Internal(format!("AES 解密结果非 UTF-8: {e}")))
    }
}
