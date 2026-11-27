use super::dto::{PermissionItem, RoleItem};
use oa_core::error::{AppError, AppResult};
use sqlx::SqlitePool;

pub async fn list(pool: &SqlitePool) -> AppResult<Vec<RoleItem>> {
    crate::position::repo::sync_position_roles(pool).await?;
    Ok(sqlx::query_as(
      "SELECT r.id,r.code,r.name,r.data_scope,r.sort,r.remark,COUNT(rp.permission_id) permission_count \
       FROM roles r LEFT JOIN role_permission rp ON rp.role_id=r.id \
       WHERE r.deleted_at IS NULL GROUP BY r.id \
       ORDER BY CASE WHEN r.code='admin' THEN 0 WHEN r.code LIKE 'pos_%' THEN 1 ELSE 2 END, r.sort, r.id")
      .fetch_all(pool).await?)
}
pub async fn permissions(pool: &SqlitePool) -> AppResult<Vec<PermissionItem>> {
    Ok(sqlx::query_as(
        "SELECT id,code,name,\"group\" group_name,kind,remark FROM permissions ORDER BY \"group\",sort,id",
    )
    .fetch_all(pool)
    .await?)
}
pub async fn role_permissions(pool: &SqlitePool, role_id: i64) -> AppResult<Vec<i64>> {
    let rows: Vec<(i64,)> =
        sqlx::query_as("SELECT permission_id FROM role_permission WHERE role_id=?")
            .bind(role_id)
            .fetch_all(pool)
            .await?;
    Ok(rows.into_iter().map(|x| x.0).collect())
}
pub async fn assign(pool: &SqlitePool, role_id: i64, ids: &[i64]) -> AppResult<()> {
    let role_code: String = sqlx::query_scalar("SELECT code FROM roles WHERE id=? AND deleted_at IS NULL")
        .bind(role_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?;
    if role_code == "admin" {
        return Err(AppError::BadRequest("超级管理员权限已固定，不能修改".into()));
    }
    let mut tx = pool.begin().await?;
    sqlx::query("DELETE FROM role_permission WHERE role_id=?")
        .bind(role_id)
        .execute(&mut *tx)
        .await?;
    for id in ids {
        sqlx::query("INSERT OR IGNORE INTO role_permission(role_id,permission_id) VALUES(?,?)")
            .bind(role_id)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

pub async fn role_scope_departments(pool: &SqlitePool, role_id: i64) -> AppResult<Vec<i64>> {
    let rows: Vec<(i64,)> =
        sqlx::query_as("SELECT dept_id FROM role_data_scope_dept WHERE role_id=? ORDER BY dept_id")
            .bind(role_id)
            .fetch_all(pool)
            .await?;
    Ok(rows.into_iter().map(|(id,)| id).collect())
}

pub async fn update_data_scope(
    pool: &SqlitePool,
    role_id: i64,
    data_scope: &str,
    dept_ids: &[i64],
) -> AppResult<()> {
    let allowed = ["all", "dept", "dept_own", "self", "custom"];
    if !allowed.contains(&data_scope) {
        return Err(AppError::BadRequest("无效的数据范围".into()));
    }
    let role_code: String = sqlx::query_scalar("SELECT code FROM roles WHERE id=?")
        .bind(role_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)?;
    if role_code == "admin" && data_scope != "all" {
        return Err(AppError::BadRequest(
            "超级管理员固定拥有全部数据范围".into(),
        ));
    }
    if data_scope == "custom" && dept_ids.is_empty() {
        return Err(AppError::BadRequest(
            "自定义数据范围至少选择一个部门".into(),
        ));
    }
    let mut transaction = pool.begin().await?;
    sqlx::query("UPDATE roles SET data_scope=?,updated_at=CURRENT_TIMESTAMP WHERE id=?")
        .bind(data_scope)
        .bind(role_id)
        .execute(&mut *transaction)
        .await?;
    sqlx::query("DELETE FROM role_data_scope_dept WHERE role_id=?")
        .bind(role_id)
        .execute(&mut *transaction)
        .await?;
    if data_scope == "custom" {
        for dept_id in dept_ids {
            sqlx::query("INSERT OR IGNORE INTO role_data_scope_dept(role_id,dept_id) VALUES(?,?)")
                .bind(role_id)
                .bind(dept_id)
                .execute(&mut *transaction)
                .await?;
        }
    }
    transaction.commit().await?;
    Ok(())
}
