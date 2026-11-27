//! 用户表数据访问层。所有 SQL 集中在此，方便替换与审计。

use sqlx::SqlitePool;

use oa_core::error::{AppError, AppResult};

use super::dto::{UserBrief, UserDetail};

/// 按用户名精确匹配（含未删除、可禁用），用于登录。
pub async fn find_by_username(
    pool: &SqlitePool,
    username: &str,
) -> AppResult<Option<(i64, String, String, i32)>> {
    // (id, username, password_hash, status)
    let row = sqlx::query_as::<_, (i64, String, String, i32)>(
        "SELECT id, username, password_hash, status FROM users WHERE username = ? AND deleted_at IS NULL"
    )
    .bind(username)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

/// 分页列出用户。keyword 匹配 username / real_name / phone / email。
pub async fn list(
    pool: &SqlitePool,
    keyword: Option<&str>,
    offset: u32,
    limit: u32,
) -> AppResult<(Vec<UserBrief>, i64)> {
    let kw = keyword
        .map(|k| format!("%{}%", k))
        .unwrap_or_else(|| "%".into());
    let items: Vec<UserBrief> = sqlx::query_as::<_, UserBrief>(
        "SELECT u.id,u.username,u.real_name,u.email,u.phone,u.primary_dept_id,\
         d.name primary_dept_name,(SELECT GROUP_CONCAT(x, '、') FROM (\
           SELECT p.name x FROM positions p INNER JOIN user_position up ON up.position_id=p.id WHERE up.user_id=u.id \
           UNION ALL SELECT '超级管理员' FROM user_role ur INNER JOIN roles r ON r.id=ur.role_id \
           WHERE ur.user_id=u.id AND r.code='admin')) role_names,\
         u.status,u.created_at FROM users u LEFT JOIN depts d ON d.id=u.primary_dept_id \
         WHERE u.deleted_at IS NULL AND (u.username LIKE ? OR u.real_name LIKE ? \
         OR u.phone LIKE ? OR u.email LIKE ?) ORDER BY u.id DESC LIMIT ? OFFSET ?",
    )
    .bind(&kw)
    .bind(&kw)
    .bind(&kw)
    .bind(&kw)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await?;

    let (total,): (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM users u WHERE u.deleted_at IS NULL AND \
         (u.username LIKE ? OR u.real_name LIKE ? OR u.phone LIKE ? OR u.email LIKE ?)",
    )
    .bind(&kw)
    .bind(&kw)
    .bind(&kw)
    .bind(&kw)
    .fetch_one(pool)
    .await?;
    Ok((items, total))
}

pub async fn get(pool: &SqlitePool, id: i64) -> AppResult<Option<UserBrief>> {
    let row = sqlx::query_as::<_, UserBrief>(
        "SELECT u.id,u.username,u.real_name,u.email,u.phone,u.primary_dept_id,\
         d.name primary_dept_name,(SELECT GROUP_CONCAT(x, '、') FROM (\
           SELECT p.name x FROM positions p INNER JOIN user_position up ON up.position_id=p.id WHERE up.user_id=u.id \
           UNION ALL SELECT '超级管理员' FROM user_role ur INNER JOIN roles r ON r.id=ur.role_id \
           WHERE ur.user_id=u.id AND r.code='admin')) role_names,\
         u.status,u.created_at FROM users u LEFT JOIN depts d ON d.id=u.primary_dept_id \
         WHERE u.id=? AND u.deleted_at IS NULL",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn insert_user(
    pool: &SqlitePool,
    username: &str,
    password_hash: &str,
    real_name: &str,
    email: Option<&str>,
    phone: Option<&str>,
    primary_dept_id: Option<i64>,
) -> AppResult<i64> {
    let res = sqlx::query(
        "INSERT INTO users (username, password_hash, real_name, email, phone, primary_dept_id, status, created_at, updated_at) \
         VALUES (?, ?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
    )
    .bind(username).bind(password_hash).bind(real_name)
    .bind(email).bind(phone).bind(primary_dept_id)
    .execute(pool).await?;
    Ok(res.last_insert_rowid())
}

pub async fn soft_delete(pool: &SqlitePool, id: i64) -> AppResult<u64> {
    let res = sqlx::query("UPDATE users SET deleted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND deleted_at IS NULL")
        .bind(id).execute(pool).await?;
    Ok(res.rows_affected())
}

pub async fn set_relations(
    pool: &SqlitePool,
    user_id: i64,
    primary_dept_id: Option<i64>,
    dept_ids: &[i64],
    position_ids: &[i64],
    role_ids: &[i64],
) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM user_dept     WHERE user_id = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM user_position WHERE user_id = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM user_role     WHERE user_id = ?")
        .bind(user_id)
        .execute(&mut *tx)
        .await?;
    for dept in dept_ids {
        sqlx::query("INSERT INTO user_dept (user_id, dept_id, is_primary) VALUES (?, ?, ?)")
            .bind(user_id)
            .bind(dept)
            .bind(if Some(*dept) == primary_dept_id {
                1i32
            } else {
                0i32
            })
            .execute(&mut *tx)
            .await?;
    }
    for pos in position_ids {
        sqlx::query(
            "INSERT INTO user_position (user_id,position_id,dept_id) \
             SELECT ?,id,dept_id FROM positions WHERE id=? AND deleted_at IS NULL",
        )
        .bind(user_id)
        .bind(pos)
        .execute(&mut *tx)
        .await?;
    }
    for role in role_ids {
        sqlx::query("INSERT INTO user_role (user_id, role_id) VALUES (?, ?)")
            .bind(user_id)
            .bind(role)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn get_detail(pool: &SqlitePool, id: i64) -> AppResult<UserDetail> {
    let user = get(pool, id).await?.ok_or(AppError::NotFound)?;
    let dept_ids: Vec<(i64,)> = sqlx::query_as(
        "SELECT dept_id FROM user_dept WHERE user_id=? ORDER BY is_primary DESC,dept_id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    let position_ids: Vec<(i64,)> = sqlx::query_as(
        "SELECT position_id FROM user_position WHERE user_id=? ORDER BY position_id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    let role_ids: Vec<(i64,)> =
        sqlx::query_as("SELECT role_id FROM user_role WHERE user_id=? ORDER BY role_id")
            .bind(id)
            .fetch_all(pool)
            .await?;
    Ok(UserDetail {
        user,
        dept_ids: dept_ids.into_iter().map(|(value,)| value).collect(),
        position_ids: position_ids.into_iter().map(|(value,)| value).collect(),
        role_ids: role_ids.into_iter().map(|(value,)| value).collect(),
    })
}

pub async fn update_user(
    pool: &SqlitePool,
    id: i64,
    real_name: &str,
    email: Option<&str>,
    phone: Option<&str>,
    primary_dept_id: Option<i64>,
    status: i32,
    password_hash: Option<&str>,
    dept_ids: &[i64],
    position_ids: &[i64],
    role_ids: &[i64],
) -> AppResult<()> {
    let mut transaction = pool.begin().await?;
    let result = sqlx::query(
        "UPDATE users SET real_name=?,email=?,phone=?,primary_dept_id=?,status=?,\
         password_hash=COALESCE(?,password_hash),updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(real_name)
    .bind(email)
    .bind(phone)
    .bind(primary_dept_id)
    .bind(status)
    .bind(password_hash)
    .bind(id)
    .execute(&mut *transaction)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    sqlx::query("DELETE FROM user_dept WHERE user_id=?")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM user_position WHERE user_id=?")
        .bind(id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM user_role WHERE user_id=?")
        .bind(id)
        .execute(&mut *transaction)
        .await?;

    for dept_id in dept_ids {
        sqlx::query("INSERT INTO user_dept(user_id,dept_id,is_primary) VALUES(?,?,?)")
            .bind(id)
            .bind(dept_id)
            .bind(if Some(*dept_id) == primary_dept_id {
                1i32
            } else {
                0i32
            })
            .execute(&mut *transaction)
            .await?;
    }

    for position_id in position_ids {
        sqlx::query(
            "INSERT INTO user_position(user_id,position_id,dept_id) \
             SELECT ?,id,dept_id FROM positions WHERE id=? AND deleted_at IS NULL",
        )
        .bind(id)
        .bind(position_id)
        .execute(&mut *transaction)
        .await?;
    }
    for role_id in role_ids {
        sqlx::query("INSERT INTO user_role(user_id,role_id) VALUES(?,?)")
            .bind(id)
            .bind(role_id)
            .execute(&mut *transaction)
            .await?;
    }
    transaction.commit().await?;
    Ok(())
}

/// 本人资料中展示的部门与职位名称
pub async fn profile_names(pool: &SqlitePool, id: i64) -> AppResult<(Vec<String>, Vec<String>)> {
    let depts = sqlx::query_scalar(
        "SELECT d.name FROM user_dept ud INNER JOIN depts d ON d.id=ud.dept_id \
         WHERE ud.user_id=? AND d.deleted_at IS NULL ORDER BY ud.is_primary DESC,d.sort,d.id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    let positions = sqlx::query_scalar(
        "SELECT p.name FROM user_position up INNER JOIN positions p ON p.id=up.position_id \
         WHERE up.user_id=? AND p.deleted_at IS NULL ORDER BY p.sort,p.id",
    )
    .bind(id)
    .fetch_all(pool)
    .await?;
    Ok((depts, positions))
}

/// 仅更新姓名与联系方式
pub async fn update_profile(
    pool: &SqlitePool,
    id: i64,
    real_name: &str,
    email: Option<&str>,
    phone: Option<&str>,
) -> AppResult<()> {
    sqlx::query(
        "UPDATE users SET real_name=?,email=?,phone=?,updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(real_name)
    .bind(email)
    .bind(phone)
    .bind(id)
    .execute(pool)
    .await?;
    Ok(())
}
