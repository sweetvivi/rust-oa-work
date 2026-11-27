//! 认证中间件。此处只提供"从 JWT 校验并加载 AuthUser"的核心函数，
//! 具体挂载到 axum Router 的中间件由 `oa-modules` 完成，因为它需要拿到 AppState。

use std::collections::HashSet;

use sqlx::SqlitePool;

use oa_core::error::{AppError, AppResult};
use oa_core::jwt;

use crate::auth_user::AuthUser;
use crate::permission::DataScopeKind;

/// 从 access token 载入 AuthUser。中间件调用它。
pub async fn verify_and_load(pool: &SqlitePool, secret: &str, token: &str) -> AppResult<AuthUser> {
    let claims = jwt::verify(secret, token, "access")?;
    load_auth_user(pool, claims.sub).await
}

/// 直接按 user_id 查询组装 AuthUser。登录成功、refresh 场景也会用到。
pub async fn load_auth_user(pool: &SqlitePool, user_id: i64) -> AppResult<AuthUser> {
    // 用户基本信息
    let user_row: Option<(i64, String, String, Option<i64>, i32)> = sqlx::query_as(
        "SELECT id, username, real_name, primary_dept_id, status FROM users WHERE id = ? AND deleted_at IS NULL"
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;
    let (id, username, real_name, primary_dept_id, status) =
        user_row.ok_or(AppError::Unauthorized)?;
    if status != 1 {
        return Err(AppError::Forbidden("用户已禁用".into()));
    }

    // 所属部门
    let dept_ids: Vec<(i64,)> = sqlx::query_as("SELECT dept_id FROM user_dept WHERE user_id = ?")
        .bind(id)
        .fetch_all(pool)
        .await?;
    let dept_ids: Vec<i64> = dept_ids.into_iter().map(|(x,)| x).collect();

    // 所任职位
    let position_ids: Vec<(i64,)> =
        sqlx::query_as("SELECT position_id FROM user_position WHERE user_id = ?")
            .bind(id)
            .fetch_all(pool)
            .await?;
    let position_ids: Vec<i64> = position_ids.into_iter().map(|(x,)| x).collect();

    // 汇总角色（并集：user_role / position_role / dept_role）
    let role_rows: Vec<(i64, String, String)> = sqlx::query_as(
        r#"
        SELECT DISTINCT r.id, r.code, r.data_scope
        FROM roles r
        WHERE r.id IN (
            SELECT role_id FROM user_role     WHERE user_id     = ?
            UNION
            SELECT role_id FROM position_role WHERE position_id IN (SELECT position_id FROM user_position WHERE user_id = ?)
            UNION
            SELECT role_id FROM dept_role     WHERE dept_id     IN (SELECT dept_id     FROM user_dept     WHERE user_id = ?)
        )
        "#,
    )
    .bind(id).bind(id).bind(id)
    .fetch_all(pool)
    .await?;

    let role_ids: Vec<i64> = role_rows.iter().map(|(i, _, _)| *i).collect();
    let role_codes: Vec<String> = role_rows.iter().map(|(_, c, _)| c.clone()).collect();
    let is_super = role_codes.iter().any(|c| c == "admin" || c == "super");

    // 数据权限：取所有角色里最大范围
    let scope_priority = |k: DataScopeKind| match k {
        DataScopeKind::All => 5,
        DataScopeKind::Custom => 4,
        DataScopeKind::Dept => 3,
        DataScopeKind::DeptOwn => 2,
        DataScopeKind::SelfOnly => 1,
    };
    let data_scope = role_rows
        .iter()
        .map(|(_, _, s)| DataScopeKind::from_code(s))
        .max_by_key(|k| scope_priority(*k))
        .unwrap_or(DataScopeKind::SelfOnly);

    // 权限点并集
    let permissions: HashSet<String> = if is_super {
        HashSet::new()
    } else if role_ids.is_empty() {
        HashSet::new()
    } else {
        let placeholders = std::iter::repeat("?")
            .take(role_ids.len())
            .collect::<Vec<_>>()
            .join(",");
        let sql = format!(
            "SELECT DISTINCT p.code FROM permissions p \
             INNER JOIN role_permission rp ON rp.permission_id = p.id \
             WHERE rp.role_id IN ({})",
            placeholders
        );
        let mut q = sqlx::query_as::<_, (String,)>(&sql);
        for rid in &role_ids {
            q = q.bind(rid);
        }
        q.fetch_all(pool).await?.into_iter().map(|(c,)| c).collect()
    };

    // 自定义数据范围：仅当 data_scope=custom 时读取
    let custom_scope_dept_ids: Vec<i64> =
        if data_scope == DataScopeKind::Custom && !role_ids.is_empty() {
            let placeholders = std::iter::repeat("?")
                .take(role_ids.len())
                .collect::<Vec<_>>()
                .join(",");
            let sql = format!(
                "SELECT DISTINCT dept_id FROM role_data_scope_dept WHERE role_id IN ({})",
                placeholders
            );
            let mut q = sqlx::query_as::<_, (i64,)>(&sql);
            for rid in &role_ids {
                q = q.bind(rid);
            }
            q.fetch_all(pool).await?.into_iter().map(|(d,)| d).collect()
        } else {
            vec![]
        };

    // 根据角色数据范围计算实际可访问部门。Dept 使用递归 CTE 包含所有子部门。
    // SelfOnly 仍保留直接部门，供工单“本人 + 本部门相关”规则使用。
    let scope_dept_ids: Vec<i64> = match data_scope {
        DataScopeKind::All => vec![],
        DataScopeKind::Dept => {
            let rows: Vec<(i64,)> = sqlx::query_as(
                r#"
                WITH RECURSIVE dept_tree(id) AS (
                    SELECT dept_id FROM user_dept WHERE user_id = ?
                    UNION
                    SELECT d.id FROM depts d
                    INNER JOIN dept_tree tree ON d.parent_id = tree.id
                    WHERE d.deleted_at IS NULL AND d.status = 1
                )
                SELECT DISTINCT id FROM dept_tree ORDER BY id
                "#,
            )
            .bind(id)
            .fetch_all(pool)
            .await?;
            rows.into_iter().map(|(dept_id,)| dept_id).collect()
        }
        DataScopeKind::DeptOwn | DataScopeKind::SelfOnly => dept_ids.clone(),
        DataScopeKind::Custom => custom_scope_dept_ids.clone(),
    };

    Ok(AuthUser {
        user_id: id,
        username,
        real_name,
        primary_dept_id,
        dept_ids,
        position_ids,
        role_codes,
        permissions,
        data_scope,
        custom_scope_dept_ids,
        scope_dept_ids,
        is_super,
    })
}

/// 供 handler 挂在自己前面的权限门禁：`require_perm(&auth, "customer.write")?`
pub fn require_perm(user: &AuthUser, code: &str) -> AppResult<()> {
    if user.has_perm(code) {
        Ok(())
    } else {
        Err(AppError::Forbidden(format!("缺少权限: {code}")))
    }
}
