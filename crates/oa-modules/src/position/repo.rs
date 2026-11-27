use std::collections::HashMap;

use super::dto::{PositionItem, PositionRow, SavePositionReq};
use oa_core::error::{AppError, AppResult};
use sqlx::SqlitePool;

pub async fn list(pool: &SqlitePool) -> AppResult<Vec<PositionItem>> {
    let rows: Vec<PositionRow> = sqlx::query_as(
        "SELECT p.id,p.code,p.name,p.dept_id,d.name dept_name,p.sort,p.status,p.remark \
         FROM positions p LEFT JOIN depts d ON d.id=p.dept_id \
         WHERE p.deleted_at IS NULL ORDER BY COALESCE(d.sort,0),p.sort,p.id",
    )
    .fetch_all(pool)
    .await?;
    let links: Vec<(i64, i64)> = sqlx::query_as(
        "SELECT position_id, role_id FROM position_role ORDER BY role_id",
    )
    .fetch_all(pool)
    .await?;
    let mut roles: HashMap<i64, Vec<i64>> = HashMap::new();
    for (position_id, role_id) in links {
        roles.entry(position_id).or_default().push(role_id);
    }
    Ok(rows
        .into_iter()
        .map(|row| PositionItem {
            role_ids: roles.remove(&row.id).unwrap_or_default(),
            id: row.id,
            code: row.code,
            name: row.name,
            dept_id: row.dept_id,
            dept_name: row.dept_name,
            sort: row.sort,
            status: row.status,
            remark: row.remark,
        })
        .collect())
}

pub async fn create(pool: &SqlitePool, req: &SavePositionReq) -> AppResult<i64> {
    let dept_id = validate(pool, req).await?;
    let mut tx = pool.begin().await?;
    let result = sqlx::query(
        "INSERT INTO positions(code,name,dept_id,sort,status,remark,created_at,updated_at) \
         VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
    )
    .bind(req.code.trim())
    .bind(req.name.trim())
    .bind(dept_id)
    .bind(req.sort.unwrap_or(0))
    .bind(req.status.unwrap_or(1))
    .bind(&req.remark)
    .execute(&mut *tx)
    .await?;
    let id = result.last_insert_rowid();
    let dept_name = dept_name(&mut tx, dept_id).await?;
    bind_position_role(&mut tx, id, req.name.trim(), dept_name.as_deref(), req.sort.unwrap_or(0))
        .await?;
    tx.commit().await?;
    Ok(id)
}

pub async fn update(pool: &SqlitePool, id: i64, req: &SavePositionReq) -> AppResult<()> {
    let dept_id = validate(pool, req).await?;
    let mut tx = pool.begin().await?;
    let result = sqlx::query(
        "UPDATE positions SET code=?,name=?,dept_id=?,sort=?,status=?,remark=?,\
         updated_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL",
    )
    .bind(req.code.trim())
    .bind(req.name.trim())
    .bind(dept_id)
    .bind(req.sort.unwrap_or(0))
    .bind(req.status.unwrap_or(1))
    .bind(&req.remark)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    sqlx::query("UPDATE user_position SET dept_id=? WHERE position_id=?")
        .bind(dept_id)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let dept_name = dept_name(&mut tx, dept_id).await?;
    bind_position_role(&mut tx, id, req.name.trim(), dept_name.as_deref(), req.sort.unwrap_or(0))
        .await?;
    tx.commit().await?;
    Ok(())
}

pub async fn soft_delete(pool: &SqlitePool, id: i64) -> AppResult<()> {
    let mut tx = pool.begin().await?;
    let result = sqlx::query(
        "UPDATE positions SET deleted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    sqlx::query(
        "UPDATE roles SET deleted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP \
         WHERE code=? AND deleted_at IS NULL",
    )
    .bind(format!("pos_{id}"))
    .execute(&mut *tx)
    .await?;
    sqlx::query("DELETE FROM position_role WHERE position_id=?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM user_position WHERE position_id=?")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}

async fn validate(pool: &SqlitePool, req: &SavePositionReq) -> AppResult<i64> {
    if req.code.trim().is_empty() || req.name.trim().is_empty() {
        return Err(AppError::BadRequest("职位编码和名称不能为空".into()));
    }
    let Some(dept_id) = req.dept_id else {
        return Err(AppError::BadRequest("职位必须归属部门".into()));
    };
    let dept_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM depts WHERE id=? AND deleted_at IS NULL",
    )
    .bind(dept_id)
    .fetch_one(pool)
    .await?;
    if dept_count == 0 {
        return Err(AppError::BadRequest("归属部门不存在".into()));
    }
    Ok(dept_id)
}

/// 每个职位对应一条自己的角色，供「角色与权限」单独配置。
pub async fn sync_position_roles(pool: &SqlitePool) -> AppResult<()> {
    let rows: Vec<(i64, String, i32, Option<String>)> = sqlx::query_as(
        "SELECT p.id, p.name, p.sort, d.name \
         FROM positions p LEFT JOIN depts d ON d.id=p.dept_id \
         WHERE p.deleted_at IS NULL",
    )
    .fetch_all(pool)
    .await?;
    let mut tx = pool.begin().await?;
    for (id, name, sort, dept_name) in rows {
        bind_position_role(&mut tx, id, &name, dept_name.as_deref(), sort).await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn dept_name(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    dept_id: i64,
) -> AppResult<Option<String>> {
    Ok(sqlx::query_scalar("SELECT name FROM depts WHERE id=?")
        .bind(dept_id)
        .fetch_optional(&mut **tx)
        .await?)
}

async fn bind_position_role(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    position_id: i64,
    name: &str,
    dept_name: Option<&str>,
    sort: i32,
) -> AppResult<()> {
    let code = format!("pos_{position_id}");
    let existing: Option<i64> = sqlx::query_scalar("SELECT id FROM roles WHERE code=?")
        .bind(&code)
        .fetch_optional(&mut **tx)
        .await?;
    let role_id = if let Some(role_id) = existing {
        sqlx::query(
            "UPDATE roles SET name=?,remark=?,sort=?,deleted_at=NULL,\
             updated_at=CURRENT_TIMESTAMP WHERE id=?",
        )
        .bind(name)
        .bind(dept_name)
        .bind(sort)
        .bind(role_id)
        .execute(&mut **tx)
        .await?;
        role_id
    } else {
        let created = sqlx::query(
            "INSERT INTO roles(code,name,data_scope,sort,remark,created_at,updated_at) \
             VALUES(?,?,'self',?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",
        )
        .bind(&code)
        .bind(name)
        .bind(sort)
        .bind(dept_name)
        .execute(&mut **tx)
        .await?;
        created.last_insert_rowid()
    };
    sqlx::query("DELETE FROM position_role WHERE position_id=? AND role_id<>?")
        .bind(position_id)
        .bind(role_id)
        .execute(&mut **tx)
        .await?;
    sqlx::query("INSERT OR IGNORE INTO position_role(position_id,role_id) VALUES(?,?)")
        .bind(position_id)
        .bind(role_id)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
