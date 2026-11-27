use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
pub struct ProjectQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub keyword: Option<String>,
    pub status: Option<String>,
}
fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ProjectItem {
    pub id: i64,
    pub project_no: String,
    pub name: String,
    pub customer_id: Option<i64>,
    pub customer_name: Option<String>,
    pub dept_id: Option<i64>,
    pub dept_name: Option<String>,
    pub submitter_id: i64,
    pub submitter_name: Option<String>,
    pub manager_id: Option<i64>,
    pub manager_name: Option<String>,
    pub status: String,
    pub progress: i32,
    pub plan_start_at: Option<String>,
    pub plan_end_at: Option<String>,
    pub budget: Option<f64>,
    pub remark: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectReq {
    pub name: String,
    pub customer_id: Option<i64>,
    pub dept_id: Option<i64>,
    pub manager_id: Option<i64>,
    pub status: Option<String>,
    pub progress: Option<i32>,
    pub plan_start_at: Option<String>,
    pub plan_end_at: Option<String>,
    pub budget: Option<f64>,
    pub remark: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ProgressReq {
    pub progress: i32,
    pub content: Option<String>,
}

/* ---------------- 项目日报（标签模型 + 日历视图） ---------------- */

#[derive(Debug, Deserialize)]
pub struct ReportQuery {
    /// 月份 YYYY-MM；不传则默认当月（前端总会传）
    pub month: Option<String>,
    /// 精确匹配某一天 YYYY-MM-DD（可选，和 month 叠加）
    pub date: Option<String>,
    /// 按项目标签筛选，逗号分隔的项目 id
    pub project_ids: Option<String>,
    pub keyword: Option<String>,
    /// 只看本人提交的日报
    #[serde(default)]
    pub mine: bool,
}

/// 日报上的项目标签
#[derive(Debug, Serialize, Clone)]
pub struct ReportTag {
    pub id: i64,
    pub name: String,
    pub project_no: String,
}

/// 日报页专用的项目选项（不依赖 project.read 权限）
#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct ReportProjectOption {
    pub id: i64,
    pub name: String,
    pub project_no: String,
}

/// 我的日报列表（发布页下方）
#[derive(Debug, Deserialize)]
pub struct MyReportQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
}

#[derive(Debug, Serialize)]
pub struct ReportItem {
    pub id: i64,
    pub user_id: i64,
    pub user_name: String,
    pub report_date: String,
    pub status: Option<String>,
    pub content: String,
    pub created_at: String,
    /// 该日报挂的项目标签（填写时选了几个项目就有几个）
    pub tags: Vec<ReportTag>,
}

#[derive(Debug, Serialize)]
pub struct ReportDay {
    pub date: String,
    pub count: i64,
    pub items: Vec<ReportItem>,
}

/// 日历数据：按日期分组的一个月日报
#[derive(Debug, Serialize)]
pub struct ReportCalendar {
    pub month: String,
    pub total: i64,
    pub days: Vec<ReportDay>,
}

#[derive(Debug, Deserialize)]
pub struct CreateReportReq {
    /// 项目选择只作为标签挂在日报上，只产生一条日报
    pub project_ids: Vec<i64>,
    pub content: String,
    /// 可选项：done / in_progress / following
    pub status: Option<String>,
}

/// 填写日报表单需要的上下文：服务端当天日期 + 当前登录人的真实姓名
#[derive(Debug, Serialize)]
pub struct ReportMeta {
    pub today: String,
    pub user_name: String,
}

#[derive(Debug, Serialize)]
pub struct CreatedReport {
    pub id: i64,
    pub report_date: String,
}
