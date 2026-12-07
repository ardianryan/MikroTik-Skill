# Security Policy — MikroTik NetDevOps Toolkit & MCP Server

## Reporting a Vulnerability

Security and integrity are paramount when interacting with core network routing equipment. If you discover a vulnerability or security flaw in this project, please report it privately.

**Do not file a public issue.**

Please send security reports directly to:
**Ardian Ryan**: [me@ardianryan.com](mailto:me@ardianryan.com)

### What to Include in Your Report
- A detailed description of the vulnerability.
- Steps to reproduce the vulnerability (including proof of concept or sample API request).
- The potential impact on the host system or target MikroTik router.
- Any suggested mitigations or patches.

### Response Commitment
- **Initial Response:** Within 48 hours of report receipt.
- **Triage & Status Update:** Within 5 business days.
- **Fix Delivery:** As quickly as practical, followed by an advisory release.

## Supported Versions

| Version | Supported | Notes |
| :--- | :--- | :--- |
| **v2.0.0** (Current `main`) | **Supported** | Includes Pure-Rust `mtik-core` (REST + Binary API `8728`/`8729` + MNDP `UDP 5678`), Tauri v2 Desktop GUI, Winbox 1:1 Explorer, NOC Doctor, Quick Rollback Journal, and hardened security boundaries. |
| **<= v1.4.0** (Historical) | **End of Support** | Legacy Node-only releases; do not assume they include v2.0 safety, transport, or dependency hardening fixes. |

## Security Design Principles
- **Zero Credential Leakage:** Sensitive parameters (passwords, API tokens, WireGuard keys, MACs, serial numbers) are masked across console outputs, REST/Binary diagnostics, diffs, and error stacks.
- **Transport Security:** Certificate verification with explicit private-CA trust (`ROUTEROS_CA_FILE`) for TLS endpoints (HTTPS REST port `443` and RouterOS Binary API-SSL port `8729`). Plaintext HTTP and Binary API port `8728` require explicit opt-in and TLS failures never silently downgrade to unencrypted transports.
- **Safe Execution Guards:** Local CLI, TUI, and Desktop GUI mutations default to dry-run preview. Applying requires interactive approval, a reviewed target/state, and a verified 30-second `/system scheduler` watchdog paired with the local Quick Rollback Journal. Raw writes require an explicit recovery script; arbitrary scripts do not become atomic transactions.
- **UI & Memory-Safety Integrity (v2.0.0):** Pure-Rust core (`crates/mtik-core/Cargo.toml`) forbids all `unsafe` code (`unsafe_code = "forbid"`), Desktop UI (`apps/desktop/src-tauri/tauri.conf.json`) enforces strict CSP (`default-src 'self'; img-src 'self' data:; style-src 'self'`), WireGuard QR SVGs render via encoded `<img>` data URIs without `dangerouslySetInnerHTML`, and `.github/workflows/codeql.yml` runs automated CodeQL SAST plus `npm audit` verification.

## Repository incident follow-up

Two workflows containing secret-exfiltration commands were removed during this maintenance. Their removal does not establish whether previous runs leaked credentials. The repository owner must inspect historical Actions runs, revoke/rotate tokens available to those runs (especially the npm publishing token), and review published artifacts and account activity. Preserve evidence before deleting historical logs. No account tokens were rotated and no remote workflows or releases were changed by this patch.

## Current boundaries

Public HTTP MCP is knowledge-only. Router writes are local, preview-first, and require interactive approval plus a verified 30-second watchdog. Raw writes require an operator-supplied rollback. Unknown audit data is never reported as PASS. WireGuard provisioning artifacts intentionally contain client secrets and must be handled separately from ordinary sanitized diagnostics.

## Offline tools and exported files

`mtik tui --offline` and the Offline Guided Tools tab in the Desktop GUI operate locally without resolving a router target or opening a network connection. Static linting covers supported rule patterns; a clean lint report does not certify the absence of runtime vulnerabilities or firmware CVEs.

TUI exports require a new directory and refuse existing paths, including symlinks. Directories use mode `0700` and files `0600`. WireGuard `client.conf` and `router-peer.rsc` intentionally retain provisioning secrets; screenshots, logs, and review reports must exclude them. SHA256 checksums detect accidental content changes, not cryptographic authenticity.

The local fleet store (`~/.mikrotik-skill/fleet.json`) encrypts passwords using AES-256-GCM with host/user-derived key material (`hostname` + username), shared across both the Node CLI/TUI and the native Rust Desktop GUI (`mtik-core`); it is not a hardware enclave or OS keychain and cannot protect against attackers already controlling the same OS user account. Protect local accounts, `~/.mikrotik-skill/`, and exported backups accordingly.
