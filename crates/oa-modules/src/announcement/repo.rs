use oa_auth::AuthUser;
use oa_core::error::{AppError, AppResult};
use serde::Serialize;
use sqlx::SqlitePool;

const SETTING_KEY: &str = "announcement_publisher_roles";
const LIST_LIMIT: i64 = 20;

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct AnnouncementItem {
    pub id: i64,
    pub title: String,
    pub content: String,
    pub author_name: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize)]
pub struct AnnouncementBoard {
    pub items: Vec<AnnouncementItem>,
    pub can_publish: bool,
    pub can_manage: bool,
}

#[derive(Debug, Serialize)]
pub struct PublisherRole {
    pub id: i64,
    pub code: String,
    pub name: String,
    pub remark: Option<String>,
    pub locked: bool,
}

#[derive(Debug, Serialize)]
pub struct PublisherSettings {
    pub role_ids: Vec<i64>,
    pub roles: Vec<PublisherRole>,
}

#[derive(Debug, sqlx::FromRow)]
struct RoleRow {
    id: i64,
    code: String,
    name: String,
    remark: Option<String>,
}

pub async fn board(pool: &SqlitePool, user: &AuthUser) -> AppResult<AnnouncementBoard> {
    let items = sqlx::query_as::<_, AnnouncementItem>(
        "SELECT a.id, a.title, a.content, \
                COALESCE(NULLIF(u.real_name, ''), u.username, '未知') AS author_name, \
                a.created_at, a.updated_at \
         FROM announcements a \
         LEFT JOIN users u ON u.id = a.author_id \
         WHERE a.deleted_at IS NULL \
         ORDER BY a.id DESC \
         LIMIT ?",
    )
    .bind(LIST_LIMIT)
    .fetch_all(pool)
    .await?;
    Ok(AnnouncementBoard {
        items,
        can_publish: can_publish(pool, user).await?,
        can_manage: user.is_super,
    })
}

pub async fn create(pool: &SqlitePool, user: &AuthUser, title: &str, content: &str) -> AppResult<i64> {
    if !can_publish(pool, user).await? {
        return Err(AppError::Forbidden("当前角色不能发布公告".into()));
    }
    let (title, content) = normalize(title, content)?;
    let result = sqlx::query(
        "INSERT INTO announcements(title, content, author_id, created_at, updated_at) \
         VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
    )
    .bind(title)
    .bind(content)
    .bind(user.user_id)
    .execute(pool)
    .await?;
    Ok(result.last_insert_rowid())
}

pub async fn update(pool: &SqlitePool, user: &AuthUser, id: i64, title: &str, content: &str) -> AppResult<()> {
    ensure_manager(user)?;
    let (title, content) = normalize(title, content)?;
    let changed = sqlx::query(
        "UPDATE announcements SET title=?, content=?, updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(title)
    .bind(content)
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub async fn remove(pool: &SqlitePool, user: &AuthUser, id: i64) -> AppResult<()> {
    ensure_manager(user)?;
    let changed = sqlx::query(
        "UPDATE announcements SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .execute(pool)
    .await?
    .rows_affected();
    if changed == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub async fn publishers(pool: &SqlitePool, user: &AuthUser) -> AppResult<PublisherSettings> {
    ensure_manager(user)?;
    crate::position::repo::sync_position_roles(pool).await?;
    let rows = sqlx::query_as::<_, RoleRow>(
        "SELECT id, code, name, remark FROM roles WHERE deleted_at IS NULL \
         ORDER BY CASE WHEN code='admin' THEN 0 WHEN code LIKE 'pos_%' THEN 1 ELSE 2 END, sort, id",
    )
    .fetch_all(pool)
    .await?;
    let allowed = publisher_role_ids(pool).await?;
    let live: std::collections::HashSet<i64> = rows.iter().map(|row| row.id).collect();
    Ok(PublisherSettings {
        role_ids: allowed.into_iter().filter(|id| live.contains(id)).collect(),
        roles: rows
            .into_iter()
            .map(|row| {
                let locked = row.code == "admin" || row.code == "super";
                PublisherRole { id: row.id, code: row.code, name: row.name, remark: row.remark, locked }
            })
            .collect(),
    })
}

pub async fn update_publishers(pool: &SqlitePool, user: &AuthUser, role_ids: &[i64]) -> AppResult<Vec<i64>> {
    ensure_manager(user)?;
    let mut clean = Vec::new();
    for id in role_ids {
        if clean.contains(id) || clean.len() >= 200 {
            continue;
        }
        let code: Option<String> = sqlx::query_scalar("SELECT code FROM roles WHERE id=? AND deleted_at IS NULL")
            .bind(id)
            .fetch_optional(pool)
            .await?;
        let Some(code) = code else { continue };
        if code == "admin" || code == "super" {
            continue;
        }
        clean.push(*id);
    }
    let value = serde_json::to_string(&clean).map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query(
        "INSERT INTO system_settings(key, value, updated_at) VALUES(?, ?, CURRENT_TIMESTAMP) \
         ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=CURRENT_TIMESTAMP",
    )
    .bind(SETTING_KEY)
    .bind(value)
    .execute(pool)
    .await?;
    Ok(clean)
}

async fn can_publish(pool: &SqlitePool, user: &AuthUser) -> AppResult<bool> {
    if user.is_super {
        return Ok(true);
    }
    let allowed = publisher_role_ids(pool).await?;
    if allowed.is_empty() {
        return Ok(false);
    }
    let mine = user_role_ids(pool, user.user_id).await?;
    Ok(mine.iter().any(|id| allowed.contains(id)))
}

async fn publisher_role_ids(pool: &SqlitePool) -> AppResult<Vec<i64>> {
    let raw: Option<String> = sqlx::query_scalar("SELECT value FROM system_settings WHERE key=?")
        .bind(SETTING_KEY)
        .fetch_optional(pool)
        .await?;
    Ok(raw.and_then(|text| serde_json::from_str::<Vec<i64>>(&text).ok()).unwrap_or_default())
}

async fn user_role_ids(pool: &SqlitePool, user_id: i64) -> AppResult<Vec<i64>> {
    let rows: Vec<(i64,)> = sqlx::query_as(
        "SELECT DISTINCT r.id FROM roles r \
         WHERE r.deleted_at IS NULL AND r.id IN ( \
            SELECT role_id FROM user_role WHERE user_id = ? \
            UNION \
            SELECT role_id FROM position_role WHERE position_id IN (SELECT position_id FROM user_position WHERE user_id = ?) \
            UNION \
            SELECT role_id FROM dept_role WHERE dept_id IN (SELECT dept_id FROM user_dept WHERE user_id = ?) \
         )",
    )
    .bind(user_id)
    .bind(user_id)
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(rows.into_iter().map(|(id,)| id).collect())
}

fn ensure_manager(user: &AuthUser) -> AppResult<()> {
    if user.is_super {
        Ok(())
    } else {
        Err(AppError::Forbidden("只有管理员可以修改公告".into()))
    }
}

fn normalize(title: &str, content: &str) -> AppResult<(String, String)> {
    let title = title.trim();
    let content = content.trim();
    if title.is_empty() || title.chars().count() > 80 {
        return Err(AppError::BadRequest("标题需要 1 到 80 个字".into()));
    }
    if content.is_empty() || content.chars().count() > 2000 {
        return Err(AppError::BadRequest("正文需要 1 到 2000 个字".into()));
    }
    Ok((title.to_string(), content.to_string()))
}
