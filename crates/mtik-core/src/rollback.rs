use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

use crate::sanitizer::sanitize_text;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RollbackEntry {
    pub id: String,
    pub timestamp: String,
    pub router_name: String,
    pub host: String,
    pub action_title: String,
    pub command: String,
    pub rollback: String,
    pub status: String,
}

fn journal_paths() -> Option<(PathBuf, PathBuf)> {
    let dir = dirs::home_dir()?.join(".mikrotik-skill");
    let file = dir.join("rollback-journal.json");
    Some((dir, file))
}

pub fn list_rollback_entries(host: Option<&str>) -> Vec<RollbackEntry> {
    let Some((_, file)) = journal_paths() else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(file) else {
        return Vec::new();
    };
    let Ok(entries) = serde_json::from_str::<Vec<RollbackEntry>>(&raw) else {
        return Vec::new();
    };
    match host {
        Some(h) => entries.into_iter().filter(|e| e.host == h).collect(),
        None => entries,
    }
}

pub fn record_rollback_entry(
    router_name: &str,
    host: &str,
    action_title: &str,
    command: &str,
    rollback: &str,
) -> Result<RollbackEntry, String> {
    let Some((dir, file)) = journal_paths() else {
        return Err("Home directory unavailable".to_string());
    };
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("Failed creating journal dir: {e}"))?;
    }
    let entry = RollbackEntry {
        id: format!("rb-{}", &Uuid::new_v4().simple().to_string()[..8]),
        timestamp: Utc::now().to_rfc3339(),
        router_name: sanitize_text(router_name),
        host: sanitize_text(host),
        action_title: sanitize_text(action_title),
        command: sanitize_text(command),
        rollback: rollback.to_string(),
        status: "APPLIED".to_string(),
    };
    let mut existing = list_rollback_entries(None);
    existing.insert(0, entry.clone());
    existing.truncate(30);
    let json = serde_json::to_string_pretty(&existing).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(&file, json).map_err(|e| format!("Failed writing rollback journal: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&file, fs::Permissions::from_mode(0o600));
    }
    Ok(entry)
}

pub fn mark_rollback_executed(id: &str) -> Result<(), String> {
    let Some((_, file)) = journal_paths() else {
        return Err("Home directory unavailable".to_string());
    };
    let mut entries = list_rollback_entries(None);
    for e in &mut entries {
        if e.id == id {
            e.status = "ROLLED_BACK".to_string();
        }
    }
    let json = serde_json::to_string_pretty(&entries).map_err(|e| format!("Serialize error: {e}"))?;
    fs::write(&file, json).map_err(|e| format!("Failed updating rollback journal: {e}"))?;
    Ok(())
}
