use serde::{Deserialize, Serialize};

use crate::validation::{escape_html, validate_text_label};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotspotInput {
    pub venue_name: String,
    pub model: String,
    pub dns_name: String,
    #[serde(default)]
    pub enable_trial: bool,
    #[serde(default)]
    pub trial_uptime: Option<String>,
    #[serde(default)]
    pub voucher_rate_limit: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotspotBundle {
    pub login_html: String,
    pub status_html: String,
    pub router_os_script: String,
}

pub fn generate_hotspot_bundle(input: &HotspotInput) -> Result<HotspotBundle, String> {
    let venue = validate_text_label(input.venue_name.trim())?;
    let safe_venue = escape_html(&venue);
    let trial_uptime = input.trial_uptime.as_deref().unwrap_or("30m");
    let voucher_rate = input.voucher_rate_limit.as_deref().unwrap_or("10M/5M");
    let dns = input.dns_name.trim();

    let login_html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{safe_venue} Wi-Fi</title></head><body><main><h1>{safe_venue}</h1><p>Mode: {}</p><form name=\"login\" action=\"$(link-login-only)\" method=\"post\"><input name=\"username\" placeholder=\"Voucher / Username\" required><input name=\"password\" type=\"password\" placeholder=\"Password\"><button type=\"submit\">Connect</button></form></main></body></html>",
        escape_html(&input.model)
    );
    let status_html = format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>{safe_venue} Status</title></head><body><main><h1>{safe_venue} Connected</h1><p>User: $(username) | Uptime: $(uptime)</p></main></body></html>"
    );
    let router_os_script = format!(
        "# Hotspot Configuration ({})\n/ip hotspot profile set [find] dns-name=\"{}\" login-by={}\n/ip hotspot user profile add name=voucher-tier rate-limit=\"{}\" shared-users=1\n",
        input.model,
        dns.replace('"', ""),
        if input.enable_trial { "http-chap,http-pap,trial" } else { "http-chap,http-pap" },
        voucher_rate.replace('"', "")
    ) + &if input.enable_trial {
        format!("/ip hotspot profile set [find] trial-uptime-limit={trial_uptime}\n")
    } else {
        String::new()
    };

    Ok(HotspotBundle {
        login_html,
        status_html,
        router_os_script,
    })
}
