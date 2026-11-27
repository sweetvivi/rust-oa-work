use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct ReportReq {
    pub group_by: Vec<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct GroupValue {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Serialize)]
pub struct ReportRow {
    pub id: String,
    pub groups: Vec<GroupValue>,
    pub order_count: i64,
    pub amount: f64,
    pub cost: f64,
    pub profit: f64,
}

#[derive(Debug, Deserialize)]
pub struct CreateOrderReq {
    pub customer_id: Option<i64>,
    pub owner_user_id: Option<i64>,
    pub dept_id: Option<i64>,
    pub product_line: Option<String>,
    pub amount: f64,
    pub cost: Option<f64>,
    pub pay_status: Option<String>,
    pub sign_date: String,
    pub remark: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct OrderItem {
    pub id: i64,
    pub order_no: String,
    pub customer_name: Option<String>,
    pub owner_name: Option<String>,
    pub dept_name: Option<String>,
    pub product_line: Option<String>,
    pub amount: f64,
    pub cost: f64,
    pub profit: f64,
    pub pay_status: String,
    pub sign_date: String,
}
