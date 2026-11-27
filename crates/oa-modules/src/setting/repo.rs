use oa_core::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;

pub const SOUND_KINDS: &[&str] = &[
    "ticket_arrived",
    "ticket_assist",
    "ticket_assigned",
    "ticket_status",
    "ticket_urge",
    "ticket_urgent",
    "ai_ops",
    "system",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SoundItem {
    pub kind: String,
    pub enabled: bool,
    pub frequency: i32,
    pub repeat: i32,
    /// 该类型的中文播报。旧数据没有这一项时按类型补上。
    #[serde(default)]
    pub text: String,
    /// 已生成的 wav，用和视频相同的播放通道播出，所以能比浏览器朗读更响。
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub audio: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SoundConfig {
    pub volume: f64,
    /// `tone` 使用频率提示音，`voice` 使用已保存的中文播报。
    #[serde(default = "default_mode")]
    pub mode: String,
    /// 语速，1 为正常。所有类型共用。
    #[serde(default = "default_rate")]
    pub rate: f64,
    /// 浏览器语音名称。空字符串表示自动选中文女声。
    #[serde(default)]
    pub voice: String,
    pub items: Vec<SoundItem>,
}

fn default_mode() -> String {
    "tone".to_string()
}

fn default_rate() -> f64 {
    1.0
}

pub fn default_sounds() -> SoundConfig {
    SoundConfig {
        volume: 1.0,
        mode: default_mode(),
        rate: default_rate(),
        voice: String::new(),
        items: vec![
            item("ticket_arrived", true, 880, 2),
            item("ticket_assist", true, 740, 2),
            item("ticket_assigned", true, 660, 2),
            item("ticket_status", true, 523, 1),
            item("ticket_urge", true, 988, 3),
            item("ticket_urgent", true, 1319, 3),
            item("ai_ops", true, 1047, 2),
            item("system", true, 440, 1),
        ],
    }
}

fn default_phrase(kind: &str) -> &'static str {
    match kind {
        "ticket_arrived" => "您有新的工单",
        "ticket_assist" => "有人邀请您协助处理工单",
        "ticket_assigned" => "有工单指派给您",
        "ticket_status" => "工单进度有更新",
        "ticket_urge" => "有工单正在催办",
        "ticket_urgent" => "紧急工单，请尽快处理",
        "ai_ops" => "AI运营有新消息",
        _ => "您有一条系统消息",
    }
}

fn item(kind: &str, enabled: bool, frequency: i32, repeat: i32) -> SoundItem {
    SoundItem {
        kind: kind.to_string(),
        enabled,
        frequency,
        repeat,
        text: default_phrase(kind).to_string(),
        audio: String::new(),
    }
}

pub async fn timezone(pool: &SqlitePool) -> AppResult<String> {
    let value: Option<String> =
        sqlx::query_scalar("SELECT value FROM system_settings WHERE key='timezone'")
            .fetch_optional(pool)
            .await?;
    Ok(value.unwrap_or_else(|| "+08:00".to_string()))
}

pub async fn set_timezone(pool: &SqlitePool, value: &str) -> AppResult<()> {
    let canonical = canonicalize(value)?;
    sqlx::query(
        "INSERT INTO system_settings(key, value, updated_at) VALUES('timezone', ?, CURRENT_TIMESTAMP) \
         ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP",
    )
    .bind(canonical)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn notify_sounds(pool: &SqlitePool) -> AppResult<SoundConfig> {
    let value: Option<String> =
        sqlx::query_scalar("SELECT value FROM system_settings WHERE key='notify_sounds'")
            .fetch_optional(pool)
            .await?;
    Ok(with_phrases(value.and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_else(default_sounds)))
}

fn with_phrases(mut config: SoundConfig) -> SoundConfig {
    for item in &mut config.items {
        if item.text.trim().is_empty() {
            item.text = default_phrase(&item.kind).to_string();
        }
    }
    config
}

pub async fn set_notify_sounds(pool: &SqlitePool, config: &SoundConfig) -> AppResult<()> {
    let canonical = canonicalize_sounds(config)?;
    let raw = serde_json::to_string(&canonical).map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query(
        "INSERT INTO system_settings(key, value, updated_at) VALUES('notify_sounds', ?, CURRENT_TIMESTAMP) \
         ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP",
    )
    .bind(raw)
    .execute(pool)
    .await?;
    Ok(())
}

fn canonicalize_sounds(config: &SoundConfig) -> AppResult<SoundConfig> {
    if !(0.05..=1.0).contains(&config.volume) {
        return Err(AppError::BadRequest("音量需在 5% 到 100% 之间".into()));
    }
    let mode = if config.mode == "voice" { "voice" } else { "tone" };
    if !(0.5..=2.0).contains(&config.rate) {
        return Err(AppError::BadRequest("语速需在 0.5 到 2 倍之间".into()));
    }
    let voice: String = config.voice.trim().chars().take(80).collect();
    let mut items = Vec::with_capacity(SOUND_KINDS.len());
    for kind in SOUND_KINDS {
        let found = config.items.iter().find(|item| item.kind == *kind);
        let Some(item) = found else {
            return Err(AppError::BadRequest(format!("缺少消息类型 {kind}")));
        };
        if !(200..=4000).contains(&item.frequency) {
            return Err(AppError::BadRequest("频率需在 200 到 4000 Hz".into()));
        }
        if !(1..=3).contains(&item.repeat) {
            return Err(AppError::BadRequest("每个类型响 1 到 3 声".into()));
        }
        let text = item.text.trim();
        let text = if text.is_empty() { default_phrase(kind) } else { text };
        if text.chars().count() > 40 {
            return Err(AppError::BadRequest("每条播报不超过 40 个字".into()));
        }
        let audio = item.audio.trim();
        if audio.len() > 400_000 {
            return Err(AppError::BadRequest("生成的音频过大".into()));
        }
        items.push(SoundItem {
            kind: (*kind).to_string(),
            enabled: item.enabled,
            frequency: item.frequency,
            repeat: item.repeat,
            text: text.to_string(),
            audio: audio.to_string(),
        });
    }
    Ok(SoundConfig {
        volume: (config.volume * 100.0).round() / 100.0,
        mode: mode.to_string(),
        rate: (config.rate * 10.0).round() / 10.0,
        voice,
        items,
    })
}

/// 接受 `+08:00`、`-05:30`、`UTC+8`、`Z`，存成 `±HH:MM`。
fn canonicalize(raw: &str) -> AppResult<String> {
    let text = raw.trim();
    let body = text.strip_prefix("UTC").or_else(|| text.strip_prefix("utc")).unwrap_or(text);
    if body.is_empty() || body == "Z" || body == "z" {
        return Ok("+00:00".to_string());
    }
    let (sign, rest) = if let Some(rest) = body.strip_prefix('+') {
        (1_i32, rest)
    } else if let Some(rest) = body.strip_prefix('-') {
        (-1, rest)
    } else {
        return Err(AppError::BadRequest("时区格式应为 UTC+8 或 +08:00".into()));
    };
    let (hour_text, minute_text) = rest.split_once(':').unwrap_or((rest, "0"));
    let hour: i32 = hour_text.parse().map_err(|_| AppError::BadRequest("时区小时无效".into()))?;
    let minute: i32 = minute_text.parse().map_err(|_| AppError::BadRequest("时区分钟无效".into()))?;
    if !(0..=14).contains(&hour) || !(0..=59).contains(&minute) || (hour == 14 && minute != 0) {
        return Err(AppError::BadRequest("时区超出 UTC-12 到 UTC+14".into()));
    }
    let total = sign * (hour * 60 + minute);
    if !(-12 * 60..=14 * 60).contains(&total) {
        return Err(AppError::BadRequest("时区超出 UTC-12 到 UTC+14".into()));
    }
    let abs = total.abs();
    Ok(format!("{}{:02}:{:02}", if total < 0 { '-' } else { '+' }, abs / 60, abs % 60))
}
