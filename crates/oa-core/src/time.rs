//! 时间工具：统一用 chrono 的 UTC 时间。

use chrono::{DateTime, Utc};

pub type DateTimeUtc = DateTime<Utc>;

pub fn now() -> DateTimeUtc {
    Utc::now()
}

pub fn now_secs() -> i64 {
    Utc::now().timestamp()
}

pub fn now_millis() -> i64 {
    Utc::now().timestamp_millis()
}
