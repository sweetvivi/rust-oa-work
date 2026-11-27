use super::dto::{DeptItem, SaveDeptReq};
use oa_core::error::{AppError, AppResult};
use sqlx::SqlitePool;

pub async fn list(pool: &SqlitePool) -> AppResult<Vec<DeptItem>> {
    Ok(sqlx::query_as("SELECT d.id,d.code,d.name,d.parent_id,d.sort,d.leader_user_id,u.real_name leader_name,d.status FROM depts d LEFT JOIN users u ON u.id=d.leader_user_id WHERE d.deleted_at IS NULL ORDER BY d.parent_id,d.sort,d.id")
      .fetch_all(pool).await?)
}
pub async fn create(pool: &SqlitePool, req: &SaveDeptReq) -> AppResult<i64> {
    if req.code.trim().is_empty() || req.name.trim().is_empty() {
        return Err(AppError::BadRequest("部门编码和名称不能为空".into()));
    }
    let r=sqlx::query("INSERT INTO depts(code,name,parent_id,sort,leader_user_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
      .bind(req.code.trim()).bind(req.name.trim()).bind(req.parent_id.unwrap_or(0)).bind(req.sort.unwrap_or(0))
      .bind(req.leader_user_id).bind(req.status.unwrap_or(1)).execute(pool).await?;
    Ok(r.last_insert_rowid())
}
pub async fn update(pool: &SqlitePool, id: i64, req: &SaveDeptReq) -> AppResult<()> {
    let r=sqlx::query("UPDATE depts SET code=?,name=?,parent_id=?,sort=?,leader_user_id=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL")
      .bind(req.code.trim()).bind(req.name.trim()).bind(req.parent_id.unwrap_or(0)).bind(req.sort.unwrap_or(0))
      .bind(req.leader_user_id).bind(req.status.unwrap_or(1)).bind(id).execute(pool).await?;
    if r.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub async fn soft_delete(pool: &SqlitePool, id: i64) -> AppResult<()> {
    let exists: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM depts WHERE id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if exists == 0 {
        return Err(AppError::NotFound);
    }
    let children: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM depts WHERE parent_id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if children > 0 {
        return Err(AppError::BadRequest("请先删除或移走下级部门".into()));
    }
    let users: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_dept ud \
         INNER JOIN users u ON u.id=ud.user_id AND u.deleted_at IS NULL \
         WHERE ud.dept_id=?",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if users > 0 {
        return Err(AppError::BadRequest("部门下仍有用户，不能删除".into()));
    }
    let positions: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM positions WHERE dept_id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .fetch_one(pool)
    .await?;
    if positions > 0 {
        return Err(AppError::BadRequest("部门下仍有职位，请先删除职位".into()));
    }
    sqlx::query(
        "UPDATE depts SET deleted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .execute(pool)
    .await?;
    sqlx::query("DELETE FROM dept_role WHERE dept_id=?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn options(pool: &SqlitePool) -> AppResult<Vec<super::dto::DeptOption>> {
    Ok(sqlx::query_as(
        "SELECT id,name,parent_id FROM depts \
         WHERE deleted_at IS NULL AND status=1 ORDER BY parent_id,sort,id",
    )
    .fetch_all(pool)
    .await?)
}

pub async fn users(pool: &SqlitePool, dept_id: i64) -> AppResult<Vec<super::dto::DeptUserOption>> {
    Ok(sqlx::query_as(
        "SELECT DISTINCT u.id,COALESCE(NULLIF(u.real_name,''),u.username) name \
         FROM users u INNER JOIN user_dept ud ON ud.user_id=u.id \
         WHERE ud.dept_id=? AND u.status=1 AND u.deleted_at IS NULL \
         ORDER BY name,u.id",
    )
    .bind(dept_id)
    .fetch_all(pool)
    .await?)
}
