use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::client::RouterClient;
use crate::fleet::RouterConfig;
use crate::rollback::record_rollback_entry;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardedMutationPreview {
    pub title: String,
    pub target_host: String,
    pub command: String,
    pub rollback: String,
    pub reason: String,
    pub watchdog_seconds: u64,
}

pub fn compute_scheduler_start(date: &str, time: &str) -> Result<(String, String), String> {
    let normalized = if date.contains('/') {
        let parts: Vec<&str> = date.split('/').collect();
        if parts.len() != 3 {
            return Err("Invalid router clock date".to_string());
        }
        let months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
        let m_idx = months
            .iter()
            .position(|&m| m == parts[0].to_ascii_lowercase())
            .ok_or_else(|| "Invalid router clock month".to_string())?;
        let day: u32 = parts[1].parse().map_err(|_| "Invalid router clock day".to_string())?;
        format!("{}-{:02}-{:02}", parts[2], m_idx + 1, day)
    } else {
        date.to_string()
    };

    let d = NaiveDate::parse_from_str(&normalized, "%Y-%m-%d").map_err(|_| "Invalid router date".to_string())?;
    let t = NaiveTime::parse_from_str(time, "%H:%M:%S").map_err(|_| "Invalid router time".to_string())?;
    let deadline = NaiveDateTime::new(d, t) + Duration::seconds(30);
    Ok((
        deadline.date().format("%Y-%m-%d").to_string(),
        deadline.time().format("%H:%M:%S").to_string(),
    ))
}

pub async fn execute_guarded_script(
    config: &RouterConfig,
    router_name: &str,
    title: &str,
    command: &str,
    rollback: &str,
    reason: &str,
) -> Result<String, String> {
    if rollback.trim().is_empty() {
        return Err("A rollback script is required before guarded execution".to_string());
    }
    if reason.trim().is_empty() {
        return Err("An operational reason is required".to_string());
    }

    let client = RouterClient::new(config.clone())?;
    let (date, time) = client.get_clock().await?;
    let (start_date, start_time) = compute_scheduler_start(&date, &time)?;
    let sched_name = format!("mtik_watchdog_{}", Uuid::new_v4().simple());
    let on_event = format!("{rollback}; /system/scheduler/remove [find name=\"{sched_name}\"]");

    client
        .add_scheduler(&sched_name, "30s", &on_event, &start_date, &start_time)
        .await?;

    let schedulers = client.get_array("/system/scheduler").await?;
    let armed = schedulers.iter().find(|s| {
        s.get("name").and_then(|v| v.as_str()) == Some(sched_name.as_str())
            && s.get("on-event").and_then(|v| v.as_str()) == Some(on_event.as_str())
    });
    let Some(armed_entry) = armed else {
        let _ = client.remove_scheduler(&sched_name).await;
        return Err("Watchdog creation could not be verified; mutation blocked".to_string());
    };
    let sched_id = armed_entry
        .get(".id")
        .and_then(|v| v.as_str())
        .unwrap_or(&sched_name)
        .to_string();

    if let Err(err) = client.execute_script(command).await {
        return Err(format!(
            "Mutation failed; 30s Safe-Mode Watchdog remains armed to rollback: {err}"
        ));
    }

    let post_check = client.test_connection().await;
    if !post_check.successful {
        return Err("Post-flight connectivity check failed; 30s Watchdog will revert automatically".to_string());
    }

    client
        .remove_scheduler(&sched_id)
        .await
        .map_err(|e| format!("Watchdog disarm failed; rollback may still execute: {e}"))?;

    let rb = record_rollback_entry(router_name, &config.host, title, command, rollback)?;
    Ok(format!(
        "Applied \"{title}\" under 30s Safe-Mode Watchdog (rollback point: {})",
        rb.id
    ))
}
