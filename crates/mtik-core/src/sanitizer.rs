use regex::Regex;
use serde_json::{Map, Value};
use std::sync::LazyLock;

static RE_QUOTED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"\b((?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization))\s*=\s*"([^"]*)""#).expect("valid regex")
});
static RE_SINGLE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b((?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization))\s*=\s*'([^']*)'").expect("valid regex")
});
static RE_UNQUOTED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b((?i:password|passphrase|secret|private-key|preshared-key|shared-secret|token|authorization))\s*=\s*([^\s;]+)").expect("valid regex")
});
static RE_AUTH_HEADER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b((?i:Bearer|Basic))\s+[A-Za-z0-9+/=._-]{8,}").expect("valid regex")
});
static RE_MAC: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}\b").expect("valid regex")
});
static RE_SERIAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i:serial-number\s*=\s*|software-id\s*=\s*)([A-Za-z0-9-]+)").expect("valid regex")
});

const SENSITIVE_KEYS: &[&str] = &[
    "password",
    "passphrase",
    "secret",
    "private-key",
    "privatekey",
    "preshared-key",
    "presharedkey",
    "shared-secret",
    "token",
    "authorization",
    "serial-number",
    "software-id",
    "passwordencrypted",
    "mac-address",
];

pub fn sanitize_text(input: &str) -> String {
    let mut out = RE_QUOTED.replace_all(input, r#"$1="********""#).into_owned();
    out = RE_SINGLE.replace_all(&out, "$1='********'").into_owned();
    out = RE_UNQUOTED.replace_all(&out, "$1=********").into_owned();
    out = RE_AUTH_HEADER.replace_all(&out, "$1 ********").into_owned();
    out = RE_MAC.replace_all(&out, "XX:XX:XX:XX:XX:XX").into_owned();
    out = RE_SERIAL.replace_all(&out, "${1}REDACTED").into_owned();
    out
}

pub fn sanitize_json(value: &Value) -> Value {
    match value {
        Value::Null | Value::Bool(_) | Value::Number(_) => value.clone(),
        Value::String(s) => Value::String(sanitize_text(s)),
        Value::Array(items) => Value::Array(items.iter().map(sanitize_json).collect()),
        Value::Object(map) => {
            let mut clean = Map::new();
            for (k, v) in map {
                let lower = k.to_ascii_lowercase();
                if SENSITIVE_KEYS.contains(&lower.as_str()) {
                    let masked = if lower == "mac-address" {
                        "XX:XX:XX:XX:XX:XX"
                    } else if lower.contains("serial") || lower.contains("software") {
                        "REDACTED"
                    } else {
                        "********"
                    };
                    clean.insert(k.clone(), Value::String(masked.to_string()));
                } else {
                    clean.insert(k.clone(), sanitize_json(v));
                }
            }
            Value::Object(clean)
        }
    }
}
