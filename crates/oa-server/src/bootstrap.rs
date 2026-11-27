//! 首次启动 bootstrap：若 users 表为空且提供了 OA_BOOTSTRAP_ADMIN_USER / _PASSWORD，
//! 自动建一个超级管理员并关联 admin 角色。

use sqlx::SqlitePool;

use oa_core::password;

pub async fn bootstrap_admin_if_needed(pool: &SqlitePool) -> anyhow::Result<()> {
    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users WHERE deleted_at IS NULL")
        .fetch_one(pool)
        .await?;
    if count > 0 {
        return Ok(());
    }
    let user = std::env::var("OA_BOOTSTRAP_ADMIN_USER").unwrap_or_default();
    let pwd = std::env::var("OA_BOOTSTRAP_ADMIN_PASSWORD").unwrap_or_default();
    if user.trim().is_empty() || pwd.trim().is_empty() {
        tracing::warn!(
            "users 表为空，且未设置 OA_BOOTSTRAP_ADMIN_USER/PASSWORD，跳过自动 bootstrap"
        );
        return Ok(());
    }

    let hash = password::hash(&pwd).map_err(|e| anyhow::anyhow!(e.to_string()))?;

    let res = sqlx::query(
        "INSERT INTO users (username, password_hash, real_name, primary_dept_id, status, created_at, updated_at) \
         VALUES (?, ?, '系统管理员', 1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
    ).bind(&user).bind(&hash).execute(pool).await?;
    let user_id = res.last_insert_rowid();

    // 挂 admin 角色（id = 1，由 seed 初始化）
    sqlx::query("INSERT OR IGNORE INTO user_role (user_id, role_id) VALUES (?, 1)")
        .bind(user_id)
        .execute(pool)
        .await?;
    // 关联到 总公司 部门（id = 1）
    sqlx::query("INSERT OR IGNORE INTO user_dept (user_id, dept_id, is_primary) VALUES (?, 1, 1)")
        .bind(user_id)
        .execute(pool)
        .await?;

    tracing::info!(username = %user, user_id, "已自动创建超级管理员");
    Ok(())
}
