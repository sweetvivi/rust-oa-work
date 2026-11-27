use crate::middleware::{AppStateExt, CurrentUser};
use axum::Json;
use oa_auth::require_perm;
use oa_core::{error::AppResult, response::ApiResponse};
use serde::{Deserialize, Serialize};

use super::repo::{self, SoundConfig};
use super::synth;

#[derive(Debug, Serialize)]
pub struct TimezoneView {
    pub timezone: String,
}

#[derive(Debug, Deserialize)]
pub struct UpdateTimezoneReq {
    pub timezone: String,
}

pub async fn timezone(
    state: AppStateExt,
    _user: CurrentUser,
) -> AppResult<ApiResponse<TimezoneView>> {
    Ok(ApiResponse::ok(TimezoneView {
        timezone: repo::timezone(&state.db).await?,
    }))
}

pub async fn update_timezone(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<UpdateTimezoneReq>,
) -> AppResult<ApiResponse<TimezoneView>> {
    require_perm(&user.0, "role.write")?;
    repo::set_timezone(&state.db, &req.timezone).await?;
    Ok(ApiResponse::ok(TimezoneView {
        timezone: repo::timezone(&state.db).await?,
    }))
}

pub async fn notify_sounds(
    state: AppStateExt,
    _user: CurrentUser,
) -> AppResult<ApiResponse<SoundConfig>> {
    Ok(ApiResponse::ok(repo::notify_sounds(&state.db).await?))
}

pub async fn update_notify_sounds(
    state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SoundConfig>,
) -> AppResult<ApiResponse<SoundConfig>> {
    require_perm(&user.0, "role.write")?;
    repo::set_notify_sounds(&state.db, &req).await?;
    Ok(ApiResponse::ok(repo::notify_sounds(&state.db).await?))
}

#[derive(Debug, Serialize)]
pub struct VoiceList {
    pub voices: Vec<synth::InstalledVoice>,
}

pub async fn notify_voices(
    _state: AppStateExt,
    _user: CurrentUser,
) -> AppResult<ApiResponse<VoiceList>> {
    let voices = tokio::task::spawn_blocking(synth::list_voices)
        .await
        .map_err(|e| oa_core::error::AppError::Internal(e.to_string()))??;
    Ok(ApiResponse::ok(VoiceList { voices }))
}

#[derive(Debug, Deserialize)]
pub struct SynthesizeReq {
    pub text: String,
    pub voice: String,
    pub rate: f64,
}

#[derive(Debug, Serialize)]
pub struct SynthesizeResp {
    pub audio: String,
    pub voice: String,
}

pub async fn synthesize_notify(
    _state: AppStateExt,
    user: CurrentUser,
    Json(req): Json<SynthesizeReq>,
) -> AppResult<ApiResponse<SynthesizeResp>> {
    require_perm(&user.0, "role.write")?;
    let text = req.text;
    let voice = req.voice;
    let rate = req.rate;
    let clip = tokio::task::spawn_blocking(move || synth::synthesize(&text, &voice, rate))
        .await
        .map_err(|e| oa_core::error::AppError::Internal(e.to_string()))??;
    Ok(ApiResponse::ok(SynthesizeResp { audio: clip.audio, voice: clip.voice }))
}
