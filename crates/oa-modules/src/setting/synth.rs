//! 调用微软 Edge 免费在线语音接口，生成可放大的 mp3。
//! 不使用电脑本机安装的语音。

use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use oa_core::error::{AppError, AppResult};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tungstenite::{connect, Message};
use tungstenite::client::IntoClientRequest;
use uuid::Uuid;

const TOKEN: &str = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const WIN_EPOCH: u64 = 11_644_473_600;
const GEC_VERSION: &str = "1-140.0.3485.14";

const VOICES: &[(&str, &str)] = &[
    ("zh-CN-XiaoxiaoNeural", "晓晓 · 女声"),
    ("zh-CN-XiaoyiNeural", "晓伊 · 女声"),
    ("zh-CN-XiaohanNeural", "晓涵 · 女声"),
    ("zh-CN-XiaomengNeural", "晓梦 · 女声"),
    ("zh-CN-XiaoruiNeural", "晓睿 · 女声"),
    ("zh-CN-XiaozhenNeural", "晓甄 · 女声"),
    ("zh-CN-XiaoyanNeural", "晓颜 · 女声"),
    ("zh-CN-XiaochenNeural", "晓辰 · 女声"),
    ("zh-CN-XiaoxuanNeural", "晓萱 · 女声"),
    ("zh-CN-XiaomoNeural", "晓墨 · 女声"),
];

#[derive(Debug, Serialize)]
pub struct InstalledVoice {
    pub name: String,
    pub culture: String,
    pub gender: String,
    pub label: String,
}

pub struct SpeechClip {
    pub audio: String,
    pub voice: String,
}

pub fn list_voices() -> AppResult<Vec<InstalledVoice>> {
    Ok(VOICES
        .iter()
        .map(|(name, label)| InstalledVoice {
            name: (*name).to_string(),
            culture: "zh-CN".to_string(),
            gender: "Female".to_string(),
            label: (*label).to_string(),
        })
        .collect())
}

pub fn synthesize(text: &str, voice: &str, rate: f64) -> AppResult<SpeechClip> {
    let text = text.trim();
    if text.is_empty() {
        return Err(AppError::BadRequest("播报内容不能为空".into()));
    }
    let voice = choose_voice(voice);
    let audio = fetch_mp3(text, &voice, rate)?;
    Ok(SpeechClip {
        audio: base64::engine::general_purpose::STANDARD.encode(audio),
        voice,
    })
}

fn choose_voice(requested: &str) -> String {
    let requested = requested.trim();
    if let Some((name, _)) = VOICES.iter().find(|(name, _)| *name == requested) {
        return (*name).to_string();
    }
    let lower = requested.to_lowercase();
    if let Some((name, _)) = VOICES.iter().find(|(name, label)| {
        !lower.is_empty() && (name.to_lowercase().contains(&lower) || lower.contains(&label.to_lowercase()))
    }) {
        return (*name).to_string();
    }
    "zh-CN-XiaoxiaoNeural".to_string()
}

fn fetch_mp3(text: &str, voice: &str, rate: f64) -> AppResult<Vec<u8>> {
    let url = format!(
        "wss://api.msedgeservices.com/tts/cognitiveservices/websocket/v1?Ocp-Apim-Subscription-Key={TOKEN}&Sec-MS-GEC={}&Sec-MS-GEC-Version={GEC_VERSION}&ConnectionId={}",
        sec_ms_gec(),
        Uuid::new_v4().simple()
    );
    let mut request = url
        .into_client_request()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let headers = request.headers_mut();
    headers.insert("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold".parse().unwrap());
    headers.insert(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0"
            .parse()
            .unwrap(),
    );
    let (mut socket, response) = connect(request).map_err(|e| AppError::BadRequest(format!("微软语音接口连接失败: {e}")))?;
    if response.status().as_u16() != 101 {
        return Err(AppError::BadRequest(format!("微软语音接口返回 {}", response.status())));
    }
    let stamp = gmt_stamp();
    socket
        .send(Message::Text(format!(
            "X-Timestamp:{stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{{\"context\":{{\"synthesis\":{{\"audio\":{{\"metadataoptions\":{{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"}},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}}}}}"
        ).into()))
        .map_err(|e| AppError::BadRequest(format!("发送语音配置失败: {e}")))?;
    let ssml = format!(
        "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='{voice}'><prosody rate='{}' volume='+100%'>{}</prosody></voice></speak>",
        ssml_rate(rate),
        xml_escape(text),
    );
    socket
        .send(Message::Text(format!(
            "X-RequestId:{}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:{stamp}Z\r\nPath:ssml\r\n\r\n{ssml}",
            Uuid::new_v4().simple()
        ).into()))
        .map_err(|e| AppError::BadRequest(format!("发送播报内容失败: {e}")))?;

    let mut audio = Vec::new();
    for _ in 0..200 {
        let message = socket.read().map_err(|e| AppError::BadRequest(format!("读取语音数据失败: {e}")))?;
        match message {
            Message::Text(text) => {
                if text.contains("Path:turn.end") {
                    break;
                }
            }
            Message::Binary(payload) => {
                if payload.len() < 2 {
                    continue;
                }
                let header_len = u16::from_be_bytes([payload[0], payload[1]]) as usize;
                let header_end = 2 + header_len;
                if header_end > payload.len() {
                    continue;
                }
                let headers = String::from_utf8_lossy(&payload[2..header_end]);
                if headers.contains("Path:audio") {
                    audio.extend_from_slice(&payload[header_end..]);
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    if audio.len() < 100 {
        return Err(AppError::BadRequest("微软语音接口没有返回音频".into()));
    }
    Ok(audio)
}

fn sec_ms_gec() -> String {
    let unix = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let mut ticks = unix + WIN_EPOCH;
    ticks -= ticks % 300;
    ticks *= 10_000_000;
    let digest = Sha256::digest(format!("{ticks}{TOKEN}").into_bytes());
    digest.iter().map(|byte| format!("{byte:02X}")).collect()
}

fn ssml_rate(rate: f64) -> String {
    let pct = ((rate.clamp(0.5, 2.0) - 1.0) * 100.0).round() as i32;
    format!("{pct:+}%")
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn gmt_stamp() -> String {
    let unix = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let days = unix / 86_400;
    let tod = unix % 86_400;
    let hour = tod / 3600;
    let minute = (tod % 3600) / 60;
    let second = tod % 60;
    let weekday = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"][(days % 7) as usize];
    let (year, month, day) = civil_date(days);
    let month_name = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1];
    format!("{weekday} {month_name} {day:02} {year} {hour:02}:{minute:02}:{second:02} GMT+0000 (Coordinated Universal Time)")
}

fn civil_date(mut days: u64) -> (i32, usize, u32) {
    let mut year = 1970i32;
    loop {
        let year_days = if is_leap(year) { 366 } else { 365 };
        if days < year_days {
            break;
        }
        days -= year_days;
        year += 1;
    }
    let leaps = is_leap(year);
    let months = [31, if leaps { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut month = 0;
    while month < 12 && days >= months[month] {
        days -= months[month];
        month += 1;
    }
    (year, month + 1, days as u32 + 1)
}

fn is_leap(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}
