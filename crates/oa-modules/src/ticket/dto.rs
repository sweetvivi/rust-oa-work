//! 问题工单 v2 DTO：发起人 / 处理部门 / 协助部门 / 参与人；状态 processing → resolved → closed
use serde::{Deserialize, Serialize};

pub const STATUS_PROCESSING: &str = "processing";
pub const STATUS_RESOLVED: &str = "resolved";
pub const STATUS_CLOSED: &str = "closed";

#[derive(Debug, Deserialize)]
pub struct TicketQuery {
    #[serde(default = "default_page")]
    pub page: u32,
    #[serde(default = "default_page_size")]
    pub page_size: u32,
    pub keyword: Option<String>,
    pub status: Option<String>,
    pub priority: Option<String>,
    /// 按 id 精确定位（站内信跳转，仍受可见性约束）
    pub id: Option<i64>,
    /// 视角：dept 我部门的 / mine 我参与的 / initiated 我发起的 / confirm 待我确认 / all
    pub view: Option<String>,
}

fn default_page() -> u32 {
    1
}
fn default_page_size() -> u32 {
    20
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct TicketItem {
    pub id: i64,
    pub ticket_no: String,
    pub title: String,
    pub description: Option<String>,
    pub category_id: Option<i64>,
    pub category_name: Option<String>,
    pub priority: String,
    pub status: String,
    pub submitter_id: i64,
    pub submitter_name: Option<String>,
    pub submit_dept_id: Option<i64>,
    pub submit_dept_name: Option<String>,
    pub target_dept_id: Option<i64>,
    pub target_dept_name: Option<String>,
    pub assist_dept_ids: Option<String>,
    pub assist_dept_names: Option<String>,
    /// 最新进展（处理人自由填写）
    pub progress_label: Option<String>,
    pub progress_icon: Option<String>,
    pub progress_color: Option<String>,
    pub progress_at: Option<String>,
    pub participant_count: i64,
    /// 参与人姓名，顿号分隔
    pub participant_names: Option<String>,
    pub sla_deadline: Option<String>,
    pub resolved_at: Option<String>,
    pub closed_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// 当前用户：可直接参与处理（列表“参与”按钮）
    #[sqlx(default)]
    pub can_join: bool,
    /// 当前用户：已参与次数（0 = 未参与）
    #[sqlx(default)]
    pub my_actions: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Participant {
    pub user_id: i64,
    pub name: Option<String>,
    pub dept_id: Option<i64>,
    pub dept_name: Option<String>,
    pub action_count: i64,
    pub first_at: String,
    pub last_at: String,
}

/// 当前用户对该工单可做的操作，前端据此只显示可用按钮
#[derive(Debug, Default, Serialize)]
pub struct TicketPerms {
    pub is_submitter: bool,
    pub is_participant: bool,
    /// 可参与处理：写进度、邀请协助、标记完成
    pub can_handle: bool,
    pub can_confirm: bool,
    pub can_reopen: bool,
    pub can_urge: bool,
}

#[derive(Debug, Serialize)]
pub struct TicketDetail {
    #[serde(flatten)]
    pub ticket: TicketItem,
    pub participants: Vec<Participant>,
    pub perms: TicketPerms,
}

#[derive(Debug, Serialize, Default)]
pub struct TicketCounts {
    pub dept: i64,
    pub mine: i64,
    pub initiated: i64,
    pub confirm: i64,
    pub all: i64,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct TicketEventItem {
    pub id: i64,
    pub action: String,
    pub actor_id: i64,
    pub actor_name: Option<String>,
    pub actor_dept_name: Option<String>,
    pub from_value: Option<String>,
    pub to_value: Option<String>,
    pub remark: Option<String>,
    pub title: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateTicketReq {
    pub title: String,
    pub description: Option<String>,
    pub category_id: Option<i64>,
    pub priority: Option<String>,
    /// 发起部门，缺省为发起人主部门
    pub submit_dept_id: Option<i64>,
    /// 处理部门（发给哪个部门）
    pub target_dept_id: Option<i64>,
    #[serde(default)]
    pub assist_dept_ids: Vec<i64>,
}

/// 自由进度：状态名 + 内容 + 图标 + 颜色
#[derive(Debug, Deserialize)]
pub struct AddProgressReq {
    pub label: String,
    pub content: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
}

/// 通用文本操作：补充说明 / 完成说明 / 未解决原因 / 催办留言
#[derive(Debug, Default, Deserialize)]
pub struct TextReq {
    pub content: Option<String>,
}

/// 邀请协助：部门和/或具体人员
#[derive(Debug, Deserialize)]
pub struct InviteReq {
    #[serde(default)]
    pub dept_ids: Vec<i64>,
    #[serde(default)]
    pub user_ids: Vec<i64>,
    pub remark: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct UserOption {
    pub id: i64,
    pub name: String,
    pub dept_name: Option<String>,
}
