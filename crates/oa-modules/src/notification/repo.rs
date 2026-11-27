use oa_core::error::AppResult;
use serde::Serialize;
use sqlx::{QueryBuilder, SqliteConnection, SqlitePool};

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct NotificationItem {
    pub id: i64,
    pub kind: String,
    pub title: String,
    pub content: Option<String>,
    pub link: Option<String>,
    pub ref_id: Option<i64>,
    pub is_read: i32,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
pub struct NotificationSummary {
    pub unread: i64,
    /// 最新一条消息 id，前端用于判断是否有新消息到达
    pub latest_id: i64,
    /// 最新一条未读消息，前端用于弹出提示
    pub latest: Option<NotificationItem>,
}

/// 一条待发送的消息内容
pub struct NewNotification<'a> {
    pub kind: &'a str,
    pub title: &'a str,
    pub content: Option<&'a str>,
    pub link: Option<&'a str>,
    pub ref_id: Option<i64>,
}

/// 查询若干部门内全部启用成员（去重），可排除某个用户（通常是操作人）
pub async fn dept_member_ids(
    conn: &mut SqliteConnection,
    dept_ids: &[i64],
    exclude_user: Option<i64>,
) -> AppResult<Vec<i64>> {
    if dept_ids.is_empty() {
        return Ok(vec![]);
    }
    let mut qb = QueryBuilder::new(
        "SELECT DISTINCT u.id FROM users u INNER JOIN user_dept ud ON ud.user_id=u.id \
         WHERE u.status=1 AND u.deleted_at IS NULL AND ud.dept_id IN (",
    );
    let mut list = qb.separated(",");
    for id in dept_ids {
        list.push_bind(*id);
    }
    list.push_unseparated(")");
    if let Some(user_id) = exclude_user {
        qb.push(" AND u.id <> ").push_bind(user_id);
    }
    Ok(qb.build_query_scalar().fetch_all(&mut *conn).await?)
}

/// 给一批用户写入同一条消息（在调用方事务内执行，保证与业务操作一致）
pub async fn notify_users(
    conn: &mut SqliteConnection,
    user_ids: &[i64],
    message: &NewNotification<'_>,
) -> AppResult<()> {
    for user_id in user_ids {
        sqlx::query(
            "INSERT INTO notifications(user_id,kind,title,content,link,ref_id,created_at) \
             VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)",
        )
        .bind(user_id)
        .bind(message.kind)
        .bind(message.title)
        .bind(message.content)
        .bind(message.link)
        .bind(message.ref_id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

const ITEM_COLUMNS: &str = "id,kind,title,content,link,ref_id,is_read,created_at";

pub async fn list(
    pool: &SqlitePool,
    user_id: i64,
    unread_only: bool,
    page: u32,
    page_size: u32,
) -> AppResult<(Vec<NotificationItem>, i64)> {
    let filter = if unread_only { " AND is_read=0" } else { "" };
    let size = page_size.clamp(1, 100) as i64;
    let offset = page.saturating_sub(1) as i64 * size;
    let items = sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS} FROM notifications WHERE user_id=?{filter} \
         ORDER BY id DESC LIMIT ? OFFSET ?"
    ))
    .bind(user_id)
    .bind(size)
    .bind(offset)
    .fetch_all(pool)
    .await?;
    let total = sqlx::query_scalar(&format!(
        "SELECT COUNT(*) FROM notifications WHERE user_id=?{filter}"
    ))
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok((items, total))
}

pub async fn summary(pool: &SqlitePool, user_id: i64) -> AppResult<NotificationSummary> {
    let unread: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM notifications WHERE user_id=? AND is_read=0")
            .bind(user_id)
            .fetch_one(pool)
            .await?;
    let latest_id: i64 =
        sqlx::query_scalar("SELECT COALESCE(MAX(id),0) FROM notifications WHERE user_id=?")
            .bind(user_id)
            .fetch_one(pool)
            .await?;
    let latest = sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS} FROM notifications WHERE user_id=? AND is_read=0 \
         ORDER BY id DESC LIMIT 1"
    ))
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    Ok(NotificationSummary {
        unread,
        latest_id,
        latest,
    })
}

/// 只能标记自己的消息
pub async fn mark_read(pool: &SqlitePool, user_id: i64, id: i64) -> AppResult<u64> {
    Ok(sqlx::query(
        "UPDATE notifications SET is_read=1,read_at=CURRENT_TIMESTAMP \
         WHERE id=? AND user_id=? AND is_read=0",
    )
    .bind(id)
    .bind(user_id)
    .execute(pool)
    .await?
    .rows_affected())
}

pub async fn mark_all_read(pool: &SqlitePool, user_id: i64) -> AppResult<u64> {
    Ok(sqlx::query(
        "UPDATE notifications SET is_read=1,read_at=CURRENT_TIMESTAMP \
         WHERE user_id=? AND is_read=0",
    )
    .bind(user_id)
    .execute(pool)
    .await?
    .rows_affected())
}
