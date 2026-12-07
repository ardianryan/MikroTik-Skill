//! JS bindings for `src/safety/`: generated from the signatures in `port.rs` by rust-anything.
//! Regenerate with `rust-anything refresh` after changing them.

use napi_derive::napi;

pub mod js;
pub mod port;
pub mod wire;

#[allow(unused_imports)]
use serde_json::Value;
pub mod utf16;

fn panic_message(payload: &(dyn std::any::Any + Send)) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|s| (*s).to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

#[allow(dead_code)]
fn run<T>(f: impl FnOnce() -> Result<T, String>) -> napi::Result<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)) {
        Ok(result) => result.map_err(napi::Error::from_reason),
        Err(payload) => Err(napi::Error::from_reason(format!(
            "Rust panic: {}",
            panic_message(&*payload)
        ))),
    }
}

/// `formatRuleDiff`.
#[napi(js_name = "formatRuleDiff")]
pub fn format_rule_diff(diff: String) -> napi::Result<String> {
    run(move || {
        let diff = crate::js::from_json(&diff)?;
        let out = port::format_rule_diff(diff)?;
        Ok(out)
    })
}

/// `formatBatchDiff`.
#[napi(js_name = "formatBatchDiff")]
pub fn format_batch_diff(diffs: String) -> napi::Result<String> {
    run(move || {
        let diffs = crate::js::from_json(&diffs)?;
        let out = port::format_batch_diff(diffs)?;
        Ok(out)
    })
}

/// `parseRouterOsDurationSeconds`.
#[napi(js_name = "parseRouterOsDurationSeconds")]
pub fn parse_router_os_duration_seconds(raw: Option<String>) -> napi::Result<Option<f64>> {
    run(move || {
        let out = port::parse_router_os_duration_seconds(raw)?;
        Ok(out)
    })
}

/// `parsePccWanSpecs`.
#[napi(js_name = "parsePccWanSpecs")]
pub fn parse_pcc_wan_specs(specs: String) -> napi::Result<String> {
    run(move || {
        let out = port::parse_pcc_wan_specs(specs)?;
        crate::js::to_json(&out)
    })
}

/// `quoteRouterOs`.
#[napi(js_name = "quoteRouterOs")]
pub fn quote_router_os(value: String) -> napi::Result<String> {
    run(move || {
        let out = port::quote_router_os(value)?;
        Ok(out)
    })
}

/// `escapeHtml`.
#[napi(js_name = "escapeHtml")]
pub fn escape_html(value: String) -> napi::Result<String> {
    run(move || {
        let out = port::escape_html(value)?;
        Ok(out)
    })
}

/// `schedulerStart`.
#[napi(js_name = "schedulerStart")]
pub fn scheduler_start(date: String, time: String) -> napi::Result<String> {
    run(move || {
        let out = port::scheduler_start(date, time)?;
        crate::js::to_json(&out)
    })
}

/// `validateWinboxMenuPath`.
#[napi(js_name = "validateWinboxMenuPath")]
pub fn validate_winbox_menu_path(raw_path: String) -> napi::Result<String> {
    run(move || {
        let out = port::validate_winbox_menu_path(raw_path)?;
        Ok(out)
    })
}

/// `menuPathToCliPrefix`.
#[napi(js_name = "menuPathToCliPrefix")]
pub fn menu_path_to_cli_prefix(menu_path: String) -> napi::Result<String> {
    run(move || {
        let out = port::menu_path_to_cli_prefix(menu_path)?;
        Ok(out)
    })
}

/// `validateRowId`.
#[napi(js_name = "validateRowId")]
pub fn validate_row_id(id: String) -> napi::Result<String> {
    run(move || {
        let out = port::validate_row_id(id)?;
        Ok(out)
    })
}

/// `buildMenuAddCommand`.
#[napi(js_name = "buildMenuAddCommand")]
pub fn build_menu_add_command(menu_path: String, payload: String) -> napi::Result<String> {
    run(move || {
        let payload = crate::js::from_json(&payload)?;
        let out = port::build_menu_add_command(menu_path, payload)?;
        Ok(out)
    })
}

/// `buildMenuSetCommand`.
#[napi(js_name = "buildMenuSetCommand")]
pub fn build_menu_set_command(
    menu_path: String,
    id: String,
    patch: String,
) -> napi::Result<String> {
    run(move || {
        let patch = crate::js::from_json(&patch)?;
        let out = port::build_menu_set_command(menu_path, id, patch)?;
        Ok(out)
    })
}

/// `buildMenuRemoveCommand`.
#[napi(js_name = "buildMenuRemoveCommand")]
pub fn build_menu_remove_command(menu_path: String, id: String) -> napi::Result<String> {
    run(move || {
        let out = port::build_menu_remove_command(menu_path, id)?;
        Ok(out)
    })
}

// ---- the binary wire ------------------------------------------------------------------------

type WireBuffers = (
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint8Array,
    napi::bindgen_prelude::Uint32Array,
);

thread_local! {
    static WIRE: std::cell::RefCell<Option<WireBuffers>> = const { std::cell::RefCell::new(None) };
    static PENDING: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
    static SCRATCH: std::cell::RefCell<Vec<u8>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Registers the argument, result and argument-length buffers `index.cjs` uses.
#[napi(js_name = "rustAnythingWireInit")]
pub fn rust_anything_wire_init(
    input: napi::bindgen_prelude::Uint8Array,
    output: napi::bindgen_prelude::Uint8Array,
    mut len: napi::bindgen_prelude::Uint32Array,
) {
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        if let Some((_, _, old)) = w.as_mut() {
            // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
            let old = unsafe { old.as_mut() };
            if let Some(owner) = old.get_mut(1) {
                *owner = 0;
            }
        }
        // SAFETY: the call is synchronous; JS does not touch `wLen` until it returns.
        if let Some(owner) = unsafe { len.as_mut() }.get_mut(1) {
            *owner = 1;
        }
        *w = Some((input, output, len));
    });
}

/// Copies a result that did not fit into the (now larger) result buffer.
#[napi(js_name = "rustAnythingWireFlush")]
pub fn rust_anything_wire_flush() -> f64 {
    let bytes = PENDING.with(|p| std::mem::take(&mut *p.borrow_mut()));
    WIRE.with(|w| {
        let mut w = w.borrow_mut();
        let Some((_, output, _)) = w.as_mut() else {
            return -1.0;
        };
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = bytes.len().min(out.len());
        out[..n].copy_from_slice(&bytes[..n]);
        n as f64
    })
}

/// Reads the argument bytes (`wLen[0]` of them), runs `f`, and writes its result; a negative
/// return is the size of a result that did not fit, kept for `rustAnythingWireFlush`.
fn wire_io(
    f: impl FnOnce(&mut wire::Reader, &mut wire::Writer) -> Result<(), String>,
) -> napi::Result<f64> {
    WIRE.with(|cell| {
        let mut guard = cell.borrow_mut();
        let Some((input, output, len)) = guard.as_mut() else {
            return Err(napi::Error::from_reason(
                "rust-anything: the wire buffers are not registered",
            ));
        };
        let len = (len.first().copied().unwrap_or(0) as usize).min(input.len());
        let mut w = wire::Writer(SCRATCH.with(|s| std::mem::take(&mut *s.borrow_mut())));
        w.0.clear();
        let result = run(|| f(&mut wire::Reader::new(&input[..len]), &mut w));
        let keep = |w: wire::Writer| SCRATCH.with(|s| *s.borrow_mut() = w.0);
        match result {
            // A result of another shape than the TS type: JS runs the call through JSON.
            Err(e) if e.reason.starts_with(wire::MISMATCH) => {
                keep(w);
                return Ok(f64::NAN);
            }
            Err(e) => {
                keep(w);
                let mut m = wire::Writer::default();
                m.string16(&e.reason);
                // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
                let out = unsafe { output.as_mut() };
                if m.0.len() > out.len() {
                    return Err(e);
                }
                out[..m.0.len()].copy_from_slice(&m.0);
                return Ok(f64::INFINITY);
            }
            Ok(()) => {}
        }
        // SAFETY: the call is synchronous; JS does not touch `output` until it returns.
        let out = unsafe { output.as_mut() };
        let n = w.0.len();
        if n > out.len() {
            PENDING.with(|p| *p.borrow_mut() = w.0);
            return Ok(-(n as f64));
        }
        out[..n].copy_from_slice(&w.0);
        keep(w);
        Ok(n as f64)
    })
}

static S_FORMAT_RULE_DIFF_0: wire::Schema = wire::Schema::Dyn;

/// `formatRuleDiff` over the binary wire.
#[napi(js_name = "formatRuleDiffWire")]
pub fn format_rule_diff_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let diff: serde_json::Value = wire::read_value(r, &S_FORMAT_RULE_DIFF_0)?;
        let out = &port::format_rule_diff(diff)?;
        w.string16(out);
        Ok(())
    })
}

static S_FORMAT_BATCH_DIFF_0: wire::Schema = wire::Schema::List(&wire::Schema::Obj(&[
    ("type", wire::Schema::Str16),
    ("target", wire::Schema::Str16),
    ("details", wire::Schema::Map16(&wire::Schema::Dyn)),
    (
        "previous",
        wire::Schema::OptJs(&wire::Schema::Map16(&wire::Schema::Dyn)),
    ),
]));

/// `formatBatchDiff` over the binary wire.
#[napi(js_name = "formatBatchDiffWire")]
pub fn format_batch_diff_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let diffs: Vec<serde_json::Value> =
            r.list(|r| wire::read_value(r, S_FORMAT_BATCH_DIFF_0.inner()))?;
        let out = &port::format_batch_diff(diffs)?;
        w.string16(out);
        Ok(())
    })
}

/// `parseRouterOsDurationSeconds` over the binary wire.
#[napi(js_name = "parseRouterOsDurationSecondsWire")]
pub fn parse_router_os_duration_seconds_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let raw: Option<String> = r.opt_js(|r| r.string16())?;
        let out = &port::parse_router_os_duration_seconds(raw)?;
        match out {
            Some(x0) => {
                w.tag(1);
                w.f64(*x0);
            }
            None => w.tag(2),
        }
        Ok(())
    })
}

static S_PARSE_PCC_WAN_SPECS_OUT: wire::Schema = wire::Schema::List(&wire::Schema::Obj(&[
    ("name", wire::Schema::Str16),
    ("gateway", wire::Schema::OptJs(&wire::Schema::Str16)),
    ("weight", wire::Schema::OptJs(&wire::Schema::Num)),
    ("distance", wire::Schema::OptJs(&wire::Schema::Num)),
]));

/// `parsePccWanSpecs` over the binary wire.
#[napi(js_name = "parsePccWanSpecsWire")]
pub fn parse_pcc_wan_specs_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let specs: String = r.string16()?;
        let out = &port::parse_pcc_wan_specs(specs)?;
        w.tag(1);
        w.count(out.len());
        for x0 in out.iter() {
            wire::write_value(w, x0, S_PARSE_PCC_WAN_SPECS_OUT.inner())?;
        }
        Ok(())
    })
}

/// `quoteRouterOs` over the binary wire.
#[napi(js_name = "quoteRouterOsWire")]
pub fn quote_router_os_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let value: String = r.string16()?;
        let out = &port::quote_router_os(value)?;
        w.string16(out);
        Ok(())
    })
}

/// `escapeHtml` over the binary wire.
#[napi(js_name = "escapeHtmlWire")]
pub fn escape_html_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let value: String = r.string16()?;
        let out = &port::escape_html(value)?;
        w.string16(out);
        Ok(())
    })
}

static S_SCHEDULER_START_OUT: wire::Schema = wire::Schema::Obj(&[
    ("start-date", wire::Schema::Str16),
    ("start-time", wire::Schema::Str16),
]);

/// `schedulerStart` over the binary wire.
#[napi(js_name = "schedulerStartWire")]
pub fn scheduler_start_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let date: String = r.string16()?;
        let time: String = r.string16()?;
        let out = &port::scheduler_start(date, time)?;
        wire::write_value(w, out, &S_SCHEDULER_START_OUT)?;
        Ok(())
    })
}

/// `validateWinboxMenuPath` over the binary wire.
#[napi(js_name = "validateWinboxMenuPathWire")]
pub fn validate_winbox_menu_path_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let raw_path: String = r.string16()?;
        let out = &port::validate_winbox_menu_path(raw_path)?;
        w.string16(out);
        Ok(())
    })
}

/// `menuPathToCliPrefix` over the binary wire.
#[napi(js_name = "menuPathToCliPrefixWire")]
pub fn menu_path_to_cli_prefix_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let menu_path: String = r.string16()?;
        let out = &port::menu_path_to_cli_prefix(menu_path)?;
        w.string16(out);
        Ok(())
    })
}

/// `validateRowId` over the binary wire.
#[napi(js_name = "validateRowIdWire")]
pub fn validate_row_id_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let id: String = r.string16()?;
        let out = &port::validate_row_id(id)?;
        w.string16(out);
        Ok(())
    })
}

static S_BUILD_MENU_ADD_COMMAND_1: wire::Schema = wire::Schema::Dyn;

/// `buildMenuAddCommand` over the binary wire.
#[napi(js_name = "buildMenuAddCommandWire")]
pub fn build_menu_add_command_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let menu_path: String = r.string16()?;
        let payload: serde_json::Value = wire::read_value(r, &S_BUILD_MENU_ADD_COMMAND_1)?;
        let out = &port::build_menu_add_command(menu_path, payload)?;
        w.string16(out);
        Ok(())
    })
}

static S_BUILD_MENU_SET_COMMAND_2: wire::Schema = wire::Schema::Dyn;

/// `buildMenuSetCommand` over the binary wire.
#[napi(js_name = "buildMenuSetCommandWire")]
pub fn build_menu_set_command_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let menu_path: String = r.string16()?;
        let id: String = r.string16()?;
        let patch: serde_json::Value = wire::read_value(r, &S_BUILD_MENU_SET_COMMAND_2)?;
        let out = &port::build_menu_set_command(menu_path, id, patch)?;
        w.string16(out);
        Ok(())
    })
}

/// `buildMenuRemoveCommand` over the binary wire.
#[napi(js_name = "buildMenuRemoveCommandWire")]
pub fn build_menu_remove_command_wire() -> napi::Result<f64> {
    wire_io(|r, w| {
        let menu_path: String = r.string16()?;
        let id: String = r.string16()?;
        let out = &port::build_menu_remove_command(menu_path, id)?;
        w.string16(out);
        Ok(())
    })
}
