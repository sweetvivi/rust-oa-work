//! 用户业务服务：登录、token 刷新、用户创建。

use oa_auth::{load_auth_user, AuthUser};
use oa_core::error::{AppError, AppResult};
use oa_core::{jwt, password};
use sqlx::SqlitePool;

use crate::state::AppState;

use super::dto::{
    CreateUserReq, LoginReq, ProfileView, RegisterReq, TokenPair, UpdateProfileReq, UpdateUserReq,
};
use super::repo;

pub async fn login(state: &AppState, req: LoginReq) -> AppResult<TokenPair> {
    let row = repo::find_by_username(&state.db, &req.username)
        .await?
        .ok_or(AppError::Unauthorized)?;
    let (id, username, hash, status) = row;
    if status != 1 {
        return Err(AppError::Forbidden("账号已禁用".into()));
    }
    let ok = password::verify(&req.password, &hash)?;
    if !ok {
        return Err(AppError::Unauthorized);
    }
    let user = load_auth_user(&state.db, id).await?;
    issue_tokens(state, id, &username, user, None)
}

pub async fn refresh(state: &AppState, refresh_token: &str) -> AppResult<TokenPair> {
    let claims = jwt::verify(&state.cfg.jwt.secret, refresh_token, "refresh")?;
    let user = load_auth_user(&state.db, claims.sub).await?;
    let username = user.username.clone();
    // 沿用这次登录的到期时间，使用过程中不会把一个月重新顺延。
    issue_tokens(state, claims.sub, &username, user, Some(claims.exp))
}

fn issue_tokens(
    state: &AppState,
    user_id: i64,
    username: &str,
    user: AuthUser,
    refresh_exp: Option<i64>,
) -> AppResult<TokenPair> {
    let now = chrono::Utc::now().timestamp();
    let refresh_ttl = match refresh_exp {
        Some(exp) => exp.saturating_sub(now).max(1),
        None => state.cfg.jwt.refresh_ttl_secs,
    };
    let access_ttl = state.cfg.jwt.access_ttl_secs.min(refresh_ttl);
    let access = jwt::issue(
        &state.cfg.jwt.secret,
        user_id,
        username,
        access_ttl,
        "access",
    )?;
    let refresh = jwt::issue(
        &state.cfg.jwt.secret,
        user_id,
        username,
        refresh_ttl,
        "refresh",
    )?;
    Ok(TokenPair {
        access_token: access,
        refresh_token: refresh,
        access_expires_in: access_ttl,
        refresh_expires_in: refresh_ttl,
        user,
    })
}

pub async fn create_user(state: &AppState, req: CreateUserReq) -> AppResult<i64> {
    let username = req.username.trim();
    if username.len() < 3
        || !username
            .chars()
            .all(|value| value.is_ascii_alphanumeric() || value == '_' || value == '.')
    {
        return Err(AppError::BadRequest(
            "用户名至少 3 位，且仅支持字母、数字、下划线和点".into(),
        ));
    }
    if req.password.len() < 6 || req.real_name.trim().is_empty() {
        return Err(AppError::BadRequest(
            "真实姓名不能为空，密码长度至少 6 位".into(),
        ));
    }
    if repo::find_by_username(&state.db, username).await?.is_some() {
        return Err(AppError::Conflict("用户名已存在".into()));
    }
    let mut dept_ids = req.dept_ids.clone();
    if let Some(primary) = req.primary_dept_id {
        if !dept_ids.contains(&primary) {
            dept_ids.push(primary);
        }
    }
    let mut position_ids = req.position_ids.clone();
    normalize_ids(&mut dept_ids);
    normalize_ids(&mut position_ids);
    let role_ids = kept_role_ids(&state.db, username).await?;
    validate_relations(
        &state.db,
        req.primary_dept_id,
        &dept_ids,
        &position_ids,
        &role_ids,
    )
    .await?;
    let hash = password::hash(&req.password)?;
    let id = repo::insert_user(
        &state.db,
        username,
        &hash,
        req.real_name.trim(),
        req.email.as_deref(),
        req.phone.as_deref(),
        req.primary_dept_id,
    )
    .await?;
    repo::set_relations(
        &state.db,
        id,
        req.primary_dept_id,
        &dept_ids,
        &position_ids,
        &role_ids,
    )
    .await?;
    Ok(id)
}

/// 公开注册：不分配系统角色，权限等管理员指定职位后再生效。
pub async fn register(state: &AppState, req: RegisterReq) -> AppResult<TokenPair> {
    let username = req.username.trim().to_string();
    let real_name = req.real_name.trim().to_string();
    if username.len() < 3 {
        return Err(AppError::BadRequest("用户名至少 3 个字符".into()));
    }
    if !username
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
    {
        return Err(AppError::BadRequest(
            "用户名仅支持字母 / 数字 / 下划线 / 点".into(),
        ));
    }
    if req.password.len() < 6 {
        return Err(AppError::BadRequest("密码至少 6 个字符".into()));
    }
    if real_name.is_empty() {
        return Err(AppError::BadRequest("真实姓名不可为空".into()));
    }
    if repo::find_by_username(&state.db, &username)
        .await?
        .is_some()
    {
        return Err(AppError::Conflict("用户名已存在".into()));
    }

    let hash = password::hash(&req.password)?;
    let user_id = repo::insert_user(
        &state.db,
        &username,
        &hash,
        &real_name,
        req.email.as_deref(),
        req.phone.as_deref(),
        None,
    )
    .await?;

    let user = load_auth_user(&state.db, user_id).await?;
    issue_tokens(state, user_id, &username, user, None)
}

/// 功能权限只来自职位。系统角色只保留初始超管的 admin，避免再叠一层种子权限。
async fn kept_role_ids(pool: &SqlitePool, username: &str) -> AppResult<Vec<i64>> {
    if username != "s1hai001" {
        return Ok(Vec::new());
    }
    let admin_role: Option<i64> =
        sqlx::query_scalar("SELECT id FROM roles WHERE code='admin' AND deleted_at IS NULL")
            .fetch_optional(pool)
            .await?;
    Ok(admin_role.into_iter().collect())
}

fn normalize_ids(values: &mut Vec<i64>) {
    values.sort_unstable();
    values.dedup();
}

async fn validate_relations(
    pool: &SqlitePool,
    primary_dept_id: Option<i64>,
    dept_ids: &[i64],
    position_ids: &[i64],
    role_ids: &[i64],
) -> AppResult<()> {
    if let Some(primary) = primary_dept_id {
        if !dept_ids.contains(&primary) {
            return Err(AppError::BadRequest("主部门必须包含在所属部门中".into()));
        }
    }
    for dept_id in dept_ids {
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM depts WHERE id=? AND status=1 AND deleted_at IS NULL",
        )
        .bind(dept_id)
        .fetch_one(pool)
        .await?;
        if count == 0 {
            return Err(AppError::BadRequest(format!(
                "部门 #{dept_id} 不存在或已禁用"
            )));
        }
    }

    for position_id in position_ids {
        let row: Option<(Option<i64>,)> = sqlx::query_as(
            "SELECT dept_id FROM positions WHERE id=? AND status=1 AND deleted_at IS NULL",
        )
        .bind(position_id)
        .fetch_optional(pool)
        .await?;
        let position_dept = row
            .ok_or_else(|| AppError::BadRequest(format!("职位 #{position_id} 不存在或已禁用")))?
            .0;
        let Some(dept_id) = position_dept else {
            return Err(AppError::BadRequest("职位必须归属部门后才能分配给用户".into()));
        };
        if !dept_ids.contains(&dept_id) {
            return Err(AppError::BadRequest("所选部门职位不属于用户的所属部门".into()));
        }
    }
    for role_id in role_ids {
        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM roles WHERE id=? AND deleted_at IS NULL")
                .bind(role_id)
                .fetch_one(pool)
                .await?;
        if count == 0 {
            return Err(AppError::BadRequest(format!("角色 #{role_id} 不存在")));
        }
    }
    Ok(())
}

pub async fn update_user(state: &AppState, user_id: i64, request: UpdateUserReq) -> AppResult<()> {
    let detail = repo::get_detail(&state.db, user_id).await?;
    let is_system_admin = detail.user.username == "s1hai001";
    let real_name = request.real_name.unwrap_or(detail.user.real_name);
    if real_name.trim().is_empty() {
        return Err(AppError::BadRequest("真实姓名不能为空".into()));
    }
    let email = request.email.or(detail.user.email);
    let phone = request.phone.or(detail.user.phone);
    let status = if is_system_admin {
        1
    } else {
        request.status.unwrap_or(detail.user.status)
    };

    let mut dept_ids = request.dept_ids.unwrap_or(detail.dept_ids);
    let mut position_ids = request.position_ids.unwrap_or(detail.position_ids);
    normalize_ids(&mut dept_ids);
    normalize_ids(&mut position_ids);
    let role_ids = kept_role_ids(&state.db, &detail.user.username).await?;

    let preferred_primary = request.primary_dept_id.or(detail.user.primary_dept_id);
    let primary_dept_id = preferred_primary
        .filter(|id| dept_ids.contains(id))
        .or_else(|| dept_ids.first().copied());
    let password_hash = match request.password.as_deref().map(str::trim) {
        Some(password) if !password.is_empty() => {
            if password.len() < 6 {
                return Err(AppError::BadRequest("新密码至少 6 个字符".into()));
            }
            Some(password::hash(password)?)
        }
        _ => None,
    };
    validate_relations(
        &state.db,
        primary_dept_id,
        &dept_ids,
        &position_ids,
        &role_ids,
    )
    .await?;
    repo::update_user(
        &state.db,
        user_id,
        real_name.trim(),
        email.as_deref(),
        phone.as_deref(),
        primary_dept_id,
        status,
        password_hash.as_deref(),
        &dept_ids,
        &position_ids,
        &role_ids,
    )
    .await
}

pub async fn profile(state: &AppState, user_id: i64) -> AppResult<ProfileView> {
    let user = repo::get(&state.db, user_id)
        .await?
        .ok_or(AppError::NotFound)?;
    let (dept_names, position_names) = repo::profile_names(&state.db, user_id).await?;
    Ok(ProfileView {
        user,
        dept_names,
        position_names,
    })
}

/// 空字符串视为清空
fn optional_text(value: Option<String>) -> Option<String> {
    value
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
}

fn valid_email(email: &str) -> bool {
    let mut parts = email.split('@');
    match (parts.next(), parts.next(), parts.next()) {
        (Some(name), Some(domain), None) => {
            !name.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
        }
        _ => false,
    }
}

fn valid_phone(phone: &str) -> bool {
    // 允许数字、+、-、空格，兼容座机与国际号码
    let digits = phone.chars().filter(char::is_ascii_digit).count();
    (5..=20).contains(&digits)
        && phone
            .chars()
            .all(|c| c.is_ascii_digit() || matches!(c, '+' | '-' | ' '))
}

pub async fn update_profile(
    state: &AppState,
    user_id: i64,
    request: UpdateProfileReq,
) -> AppResult<ProfileView> {
    let real_name = request.real_name.trim();
    if real_name.is_empty() || real_name.chars().count() > 32 {
        return Err(AppError::BadRequest(
            "姓名不能为空且不超过 32 个字符".into(),
        ));
    }
    let email = optional_text(request.email);
    if email
        .as_deref()
        .is_some_and(|value| !valid_email(value) || value.len() > 128)
    {
        return Err(AppError::BadRequest("邮箱格式不正确".into()));
    }
    let phone = optional_text(request.phone);
    if phone.as_deref().is_some_and(|value| !valid_phone(value)) {
        return Err(AppError::BadRequest("手机号格式不正确".into()));
    }
    repo::update_profile(
        &state.db,
        user_id,
        real_name,
        email.as_deref(),
        phone.as_deref(),
    )
    .await?;
    profile(state, user_id).await
}
