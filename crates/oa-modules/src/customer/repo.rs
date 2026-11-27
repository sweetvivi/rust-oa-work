use oa_auth::{AuthUser, DataScopeKind};
use oa_core::error::{AppError, AppResult};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use uuid::Uuid;

use super::dto::{CustomerItem, CustomerQuery, SaveCustomerReq};

fn push_filters(qb: &mut QueryBuilder<'_, Sqlite>, q: &CustomerQuery, user: &AuthUser) {
    qb.push(" WHERE c.deleted_at IS NULL");
    if let Some(keyword) = q.keyword.as_deref().filter(|v| !v.trim().is_empty()) {
        let like = format!("%{}%", keyword.trim());
        qb.push(" AND (c.name LIKE ")
            .push_bind(like.clone())
            .push(" OR c.code LIKE ")
            .push_bind(like.clone())
            .push(" OR c.industry LIKE ")
            .push_bind(like)
            .push(")");
    }
    if let Some(status) = q.status.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND c.status = ").push_bind(status.to_owned());
    }
    if let Some(level) = q.level.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND c.level = ").push_bind(level.to_owned());
    }
    if user.is_super || user.data_scope == DataScopeKind::All {
        return;
    }
    if user.data_scope == DataScopeKind::SelfOnly {
        qb.push(" AND c.owner_user_id = ").push_bind(user.user_id);
        return;
    }
    let dept_ids = if user.data_scope == DataScopeKind::Custom {
        &user.custom_scope_dept_ids
    } else {
        &user.dept_ids
    };
    if dept_ids.is_empty() {
        qb.push(" AND 1 = 0");
        return;
    }
    qb.push(" AND c.dept_id IN (");
    let mut separated = qb.separated(", ");
    for id in dept_ids {
        separated.push_bind(*id);
    }
    separated.push_unseparated(")");
}

pub async fn list(
    pool: &SqlitePool,
    q: &CustomerQuery,
    user: &AuthUser,
) -> AppResult<(Vec<CustomerItem>, i64)> {
    let mut items_qb = QueryBuilder::new(
        "SELECT c.id,c.code,c.name,c.industry,c.level,c.source,c.region,c.status,\
         c.owner_user_id,u.real_name owner_name,c.dept_id,d.name dept_name,\
         c.next_follow_at,c.remark,c.created_at FROM customers c \
         LEFT JOIN users u ON u.id=c.owner_user_id LEFT JOIN depts d ON d.id=c.dept_id",
    );
    push_filters(&mut items_qb, q, user);
    items_qb
        .push(" ORDER BY c.id DESC LIMIT ")
        .push_bind(q.page_size.clamp(1, 100) as i64)
        .push(" OFFSET ")
        .push_bind(q.page.saturating_sub(1) as i64 * q.page_size as i64);
    let items = items_qb
        .build_query_as::<CustomerItem>()
        .fetch_all(pool)
        .await?;

    let mut count_qb = QueryBuilder::new("SELECT COUNT(*) FROM customers c");
    push_filters(&mut count_qb, q, user);
    let total: i64 = count_qb.build_query_scalar().fetch_one(pool).await?;
    Ok((items, total))
}

pub async fn create(pool: &SqlitePool, req: &SaveCustomerReq, actor: &AuthUser) -> AppResult<i64> {
    if req.name.trim().is_empty() {
        return Err(AppError::BadRequest("客户名称不能为空".into()));
    }
    let code = format!(
        "C{}",
        &Uuid::new_v4().simple().to_string()[..10].to_uppercase()
    );
    let owner = req.owner_user_id.or(Some(actor.user_id));
    let dept = req.dept_id.or(actor.primary_dept_id);
    let result = sqlx::query(
        "INSERT INTO customers(code,name,industry,level,source,region,status,owner_user_id,dept_id,\
         next_follow_at,remark,created_by,created_at,updated_at) \
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"
    ).bind(code).bind(req.name.trim()).bind(&req.industry)
      .bind(req.level.as_deref().unwrap_or("C")).bind(&req.source).bind(&req.region)
      .bind(req.status.as_deref().unwrap_or("following")).bind(owner).bind(dept)
      .bind(&req.next_follow_at).bind(&req.remark).bind(actor.user_id)
      .execute(pool).await?;
    Ok(result.last_insert_rowid())
}

pub async fn update(pool: &SqlitePool, id: i64, req: &SaveCustomerReq) -> AppResult<()> {
    if req.name.trim().is_empty() {
        return Err(AppError::BadRequest("客户名称不能为空".into()));
    }
    let result = sqlx::query(
        "UPDATE customers SET name=?,industry=?,level=?,source=?,region=?,status=?,\
         owner_user_id=?,dept_id=?,next_follow_at=?,remark=?,updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(req.name.trim())
    .bind(&req.industry)
    .bind(req.level.as_deref().unwrap_or("C"))
    .bind(&req.source)
    .bind(&req.region)
    .bind(req.status.as_deref().unwrap_or("following"))
    .bind(req.owner_user_id)
    .bind(req.dept_id)
    .bind(&req.next_follow_at)
    .bind(&req.remark)
    .bind(id)
    .execute(pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

pub async fn delete(pool: &SqlitePool, id: i64) -> AppResult<()> {
    let result = sqlx::query(
        "UPDATE customers SET deleted_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP \
         WHERE id=? AND deleted_at IS NULL",
    )
    .bind(id)
    .execute(pool)
    .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}
