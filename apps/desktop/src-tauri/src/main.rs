#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use mtik_core::auditor::{run_full_security_audit, AuditReport};
use mtik_core::client::{ConnectionStatus, RouterClient};
use mtik_core::fleet::{
    add_fleet_device, list_safe_fleet_devices, remove_fleet_device, resolve_router_config, SafeFleetDeviceView,
};
use mtik_core::hotspot::{generate_hotspot_bundle, HotspotBundle, HotspotInput};
use mtik_core::linter::{lint_script, LintResult};
use mtik_core::mndp::{discover_mndp_neighbors, MndpNeighbor};
use mtik_core::mutation::execute_guarded_script;
use mtik_core::noc_doctor::{run_noc_diagnose, NocReport};
use mtik_core::pcc::{calculate_pcc, PccOptions, PccResult};
use mtik_core::rollback::{list_rollback_entries, mark_rollback_executed, RollbackEntry};
use mtik_core::sanitizer::sanitize_text;
use mtik_core::winbox::{
    build_menu_add_command, build_menu_remove_command, build_menu_set_command, catalog_menus, WinboxMenuEntry,
};
use mtik_core::wireguard::{provision_wireguard_client, WireGuardProvisionInput, WireGuardProvisionResult};
use serde_json::Value;
use std::collections::BTreeMap;

#[tauri::command]
async fn discover_neighbors(timeout_ms: Option<u64>) -> Vec<MndpNeighbor> {
    discover_mndp_neighbors(timeout_ms.unwrap_or(2000)).await
}

#[tauri::command]
fn fleet_list() -> Vec<SafeFleetDeviceView> {
    list_safe_fleet_devices()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn fleet_save(
    name: String,
    host: String,
    port: u16,
    user: String,
    password: String,
    use_ssl: bool,
    prefer_binary: bool,
    model: Option<String>,
) -> Result<SafeFleetDeviceView, String> {
    add_fleet_device(&name, &host, port, &user, &password, use_ssl, prefer_binary, model)
}

#[tauri::command]
fn fleet_remove(name: String) -> Result<bool, String> {
    remove_fleet_device(&name)
}

#[tauri::command]
async fn connect_router(device_name: Option<String>) -> Result<ConnectionStatus, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    Ok(client.test_connection().await)
}

#[tauri::command]
fn winbox_catalog() -> Vec<WinboxMenuEntry> {
    catalog_menus()
}

#[tauri::command]
async fn winbox_list_menu(device_name: Option<String>, menu_path: String) -> Result<Vec<Value>, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    client.list_menu(&menu_path).await
}

#[tauri::command]
fn winbox_preview_add(menu_path: String, payload: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let command = build_menu_add_command(&menu_path, &payload)?;
    let rollback = format!("/log warning \"Review removal in {menu_path}\"");
    Ok(BTreeMap::from([("command".into(), command), ("rollback".into(), rollback)]))
}

#[tauri::command]
fn winbox_preview_set(
    menu_path: String,
    id: String,
    patch: BTreeMap<String, String>,
    previous: BTreeMap<String, String>,
) -> Result<BTreeMap<String, String>, String> {
    let command = build_menu_set_command(&menu_path, &id, &patch)?;
    let rollback = build_menu_set_command(&menu_path, &id, &previous)?;
    Ok(BTreeMap::from([("command".into(), command), ("rollback".into(), rollback)]))
}

#[tauri::command]
fn winbox_preview_remove(menu_path: String, id: String) -> Result<BTreeMap<String, String>, String> {
    let command = build_menu_remove_command(&menu_path, &id)?;
    let rollback = format!("/log warning \"Manual restore required for {id} in {menu_path}\"");
    Ok(BTreeMap::from([("command".into(), command), ("rollback".into(), rollback)]))
}

#[tauri::command]
async fn apply_guarded_mutation(
    device_name: Option<String>,
    title: String,
    command: String,
    rollback: String,
    reason: String,
) -> Result<String, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let target = device_name.unwrap_or_else(|| cfg.host.clone());
    execute_guarded_script(&cfg, &target, &title, &command, &rollback, &reason).await
}

#[tauri::command]
async fn run_noc_doctor(device_name: Option<String>) -> Result<NocReport, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    run_noc_diagnose(&client).await
}

#[tauri::command]
async fn run_security_audit(device_name: Option<String>) -> Result<AuditReport, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    run_full_security_audit(&client).await
}

#[tauri::command]
async fn run_ping(device_name: Option<String>, target: String, count: Option<u8>) -> Result<Vec<Value>, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    client.run_ping(&target, count.unwrap_or(4)).await
}

#[tauri::command]
async fn run_torch(device_name: Option<String>, iface: String) -> Result<Vec<Value>, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    client.run_torch(&iface).await
}

#[tauri::command]
async fn live_traffic_poll(device_name: Option<String>) -> Result<Vec<Value>, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let client = RouterClient::new(cfg)?;
    let ifaces = client.list_menu("/interface").await?;
    let mut out = Vec::new();
    for iface in ifaces.into_iter().take(8) {
        if let Some(name) = iface.get("name").and_then(|v| v.as_str()) {
            let traffic = client.monitor_interface_traffic(name).await.unwrap_or_default();
            out.push(serde_json::json!({
                "name": name,
                "running": iface.get("running"),
                "disabled": iface.get("disabled"),
                "linkDowns": iface.get("link-downs"),
                "rxBps": traffic.get("rx-bits-per-second"),
                "txBps": traffic.get("tx-bits-per-second"),
            }));
        }
    }
    Ok(out)
}

#[tauri::command]
fn list_rollbacks(host: Option<String>) -> Vec<RollbackEntry> {
    list_rollback_entries(host.as_deref())
}

#[tauri::command]
async fn execute_rollback(device_name: Option<String>, entry_id: String) -> Result<String, String> {
    let cfg = resolve_router_config(device_name.as_deref())?;
    let entries = list_rollback_entries(Some(&cfg.host));
    let entry = entries
        .into_iter()
        .find(|e| e.id == entry_id)
        .ok_or_else(|| "Rollback entry not found".to_string())?;
    let target = device_name.unwrap_or_else(|| cfg.host.clone());
    let msg = execute_guarded_script(
        &cfg,
        &target,
        &format!("Rollback: {}", entry.action_title),
        &entry.rollback,
        &entry.command,
        &format!("Quick rollback {}", entry.id),
    )
    .await?;
    let _ = mark_rollback_executed(&entry.id);
    Ok(msg)
}

#[tauri::command]
fn generate_pcc(options: PccOptions) -> Result<PccResult, String> {
    calculate_pcc(&options)
}

#[tauri::command]
fn provision_wireguard(input: WireGuardProvisionInput) -> Result<WireGuardProvisionResult, String> {
    provision_wireguard_client(&input)
}

#[tauri::command]
fn generate_hotspot(input: HotspotInput) -> Result<HotspotBundle, String> {
    generate_hotspot_bundle(&input)
}

#[tauri::command]
fn lint_rsc(script: String) -> Result<LintResult, String> {
    lint_script(&script)
}

#[tauri::command]
fn sanitize_output(text: String) -> String {
    sanitize_text(&text)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            discover_neighbors,
            fleet_list,
            fleet_save,
            fleet_remove,
            connect_router,
            winbox_catalog,
            winbox_list_menu,
            winbox_preview_add,
            winbox_preview_set,
            winbox_preview_remove,
            apply_guarded_mutation,
            run_noc_doctor,
            run_security_audit,
            run_ping,
            run_torch,
            live_traffic_poll,
            list_rollbacks,
            execute_rollback,
            generate_pcc,
            provision_wireguard,
            generate_hotspot,
            lint_rsc,
            sanitize_output,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MikroTik NetDevOps desktop application");
}
