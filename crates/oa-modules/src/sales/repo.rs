use super::dto::{CreateOrderReq, GroupValue, OrderItem, ReportReq, ReportRow};
use oa_auth::{AuthUser, DataScopeKind};
use oa_core::error::{AppError, AppResult};
use sqlx::{QueryBuilder, Row, Sqlite, SqlitePool};
use uuid::Uuid;

fn scope(qb: &mut QueryBuilder<'_, Sqlite>, user: &AuthUser) {
    if user.is_super || user.data_scope == DataScopeKind::All {
        return;
    }
    if user.data_scope == DataScopeKind::SelfOnly {
        qb.push(" AND s.owner_user_id=").push_bind(user.user_id);
        return;
    }
    let ids = if user.data_scope == DataScopeKind::Custom {
        &user.custom_scope_dept_ids
    } else {
        &user.dept_ids
    };
    if ids.is_empty() {
        qb.push(" AND 1=0");
        return;
    }
    qb.push(" AND s.dept_id IN (");
    let mut sep = qb.separated(",");
    for id in ids {
        sep.push_bind(*id);
    }
    sep.push_unseparated(")");
}

pub async fn orders(pool: &SqlitePool, user: &AuthUser) -> AppResult<Vec<OrderItem>> {
    let mut qb = QueryBuilder::new(
        "SELECT s.id,s.order_no,c.name customer_name,u.real_name owner_name,d.name dept_name,\
       s.product_line,CAST(s.amount AS REAL) amount,CAST(s.cost AS REAL) cost,\
       CAST(s.profit AS REAL) profit,s.pay_status,s.sign_date FROM sales_orders s \
       LEFT JOIN customers c ON c.id=s.customer_id LEFT JOIN users u ON u.id=s.owner_user_id \
       LEFT JOIN depts d ON d.id=s.dept_id WHERE s.deleted_at IS NULL",
    );
    scope(&mut qb, user);
    qb.push(" ORDER BY s.sign_date DESC,s.id DESC LIMIT 100");
    Ok(qb.build_query_as::<OrderItem>().fetch_all(pool).await?)
}

pub async fn create(pool: &SqlitePool, req: &CreateOrderReq, user: &AuthUser) -> AppResult<i64> {
    if req.amount < 0.0 {
        return Err(AppError::BadRequest("销售金额不能为负数".into()));
    }
    if req.sign_date.trim().is_empty() {
        return Err(AppError::BadRequest("成交日期不能为空".into()));
    }
    let no = format!(
        "S{}",
        &Uuid::new_v4().simple().to_string()[..10].to_uppercase()
    );
    let result=sqlx::query("INSERT INTO sales_orders(order_no,customer_id,owner_user_id,dept_id,product_line,amount,cost,pay_status,sign_date,remark,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
      .bind(no).bind(req.customer_id).bind(req.owner_user_id.unwrap_or(user.user_id))
      .bind(req.dept_id.or(user.primary_dept_id)).bind(&req.product_line).bind(req.amount)
      .bind(req.cost.unwrap_or(0.0)).bind(req.pay_status.as_deref().unwrap_or("unpaid"))
      .bind(req.sign_date.trim()).bind(&req.remark).execute(pool).await?;
    Ok(result.last_insert_rowid())
}

pub async fn report(
    pool: &SqlitePool,
    req: &ReportReq,
    user: &AuthUser,
) -> AppResult<Vec<ReportRow>> {
    if req.group_by.is_empty() || req.group_by.len() > 3 {
        return Err(AppError::BadRequest("请选择 1-3 个分组维度".into()));
    }
    let expression = |key: &str| -> Option<&'static str> {
        match key {
            "dept" => Some("COALESCE(d.name,'未分配部门')"),
            "owner" => Some("COALESCE(u.real_name,'未知销售')"),
            "product_line" => Some("COALESCE(s.product_line,'未分类')"),
            "month" => Some("substr(s.sign_date,1,7)"),
            _ => None,
        }
    };
    let mut exprs = Vec::new();
    for key in &req.group_by {
        exprs.push(
            expression(key)
                .ok_or_else(|| AppError::BadRequest(format!("不支持的分组维度: {key}")))?,
        );
    }
    let mut qb = QueryBuilder::new("SELECT ");
    for (i, expr) in exprs.iter().enumerate() {
        if i > 0 {
            qb.push(",");
        }
        qb.push(*expr).push(format!(" AS group_{i}"));
    }
    qb.push(",COUNT(*) order_count,CAST(SUM(s.amount) AS REAL) amount,CAST(SUM(s.cost) AS REAL) cost,CAST(SUM(s.profit) AS REAL) profit FROM sales_orders s LEFT JOIN users u ON u.id=s.owner_user_id LEFT JOIN depts d ON d.id=s.dept_id WHERE s.deleted_at IS NULL");
    if let Some(start) = req.start_date.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND s.sign_date>=").push_bind(start.to_owned());
    }
    if let Some(end) = req.end_date.as_deref().filter(|v| !v.is_empty()) {
        qb.push(" AND s.sign_date<=").push_bind(end.to_owned());
    }
    scope(&mut qb, user);
    qb.push(" GROUP BY ");
    for (i, expr) in exprs.iter().enumerate() {
        if i > 0 {
            qb.push(",");
        }
        qb.push(*expr);
    }
    qb.push(" ORDER BY amount DESC");
    let rows = qb.build().fetch_all(pool).await?;
    let mut output = Vec::new();
    for (index, row) in rows.into_iter().enumerate() {
        let groups = req
            .group_by
            .iter()
            .enumerate()
            .map(|(i, key)| GroupValue {
                key: key.clone(),
                value: row
                    .try_get::<String, _>(format!("group_{i}").as_str())
                    .unwrap_or_else(|_| "—".into()),
            })
            .collect();
        output.push(ReportRow {
            id: format!("row-{index}"),
            groups,
            order_count: row.try_get("order_count").unwrap_or(0),
            amount: row.try_get("amount").unwrap_or(0.0),
            cost: row.try_get("cost").unwrap_or(0.0),
            profit: row.try_get("profit").unwrap_or(0.0),
        });
    }
    Ok(output)
}
