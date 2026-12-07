# Changelog

All notable changes to the **MikroTik NetDevOps Suite & MCP Server** repository will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

## [2.0.0] - 2026-12-07

### Added
- **Pure-Rust Engine (`crates/mtik-core`) & Verified `rust-anything` Parity Gate (`rust/safety-rs`)**:
  - Standalone zero-Node Rust library powering native desktop operations: RouterOS REST API (`443`/`80`), native RouterOS Binary API (`8728`/`8729` TLS), MNDP UDP `5678` LAN neighbor listener, AES-256-GCM fleet cryptography (compatible with `~/.mikrotik-skill/fleet.json`), 30-second Safe-Mode Watchdog, Quick Rollback Journal, NOC Doctor, 10-Pillar Security Auditor, Winbox 1:1 Catalog & CRUD builders, Multi-WAN PCC, Curve25519 WireGuard + SVG QR, Hotspot Portal generator, and `.rsc` Linter.
  - Bridged N-API safety crate (`rust/safety-rs`) verified against `2,999/2,999` recorded cases plus randomized fresh/perturbed property checks via `rust-anything gate`.
- **Cross-Platform Tauri v2 Dual-Mode Desktop GUI (`apps/desktop`)**:
  - Native desktop binaries (`.exe`/`.msi`, `.dmg`/`.app`, `.AppImage`/`.deb`) built directly over `mtik-core` with zero bundled Node.js runtime.
  - **Gateway & MNDP**: Encrypted AES-256 router fleet manager + one-click LAN discovery via MNDP UDP `5678`.
  - **Easy NOC Mode**: NOC Doctor (dual plain-impact & root-cause explanations with one-click Guarded Safe-Fix), 10-Pillar Security Audit, Live Interface Traffic polling, Offline Guided Tools (PCC, WireGuard QR, Hotspot, Linter), and Quick Rollback Journal.
  - **Winbox 1:1 Pro Mode**: Collapsible tree spanning 27+ curated Winbox menus plus Universal `/rest/...` explorer, multi-tab workspace, Ping & Torch diagnostics, filterable live tables, row inspector, and Add/Toggle/Edit/Remove previews guarded by the 30-second Safe-Mode Watchdog.
  - Global `Ctrl+K` Command Palette (`Cmd+K` on macOS) and automated multi-OS GitHub Actions release workflow (`.github/workflows/desktop-release.yml`).
- **TUI & CLI Winbox 1:1, NOC Doctor, Control Hub & Quick Rollback**:
  - Fullscreen Winbox 1:1 Explorer (`[w]`) and MNDP Neighbor Discovery (`[m]`/`[3]`) directly inside `mtik` TUI, plus `mtik doctor`, `mtik rollback`, `mtik neighbors`, `mtik ping`, `mtik torch`, `mtik wg`, `mtik netwatch`, and `mtik update`.
  - Git-first installation script (`./install.sh`) and zero-token upgrades (`mtik update`), removing legacy `npx` dependencies.

### Fixed
- Resolved native Binary API (`8728`/`8729`) dispatch in `crates/mtik-core` (`binary_api.rs`) so Binary API fleet profiles execute natively rather than sending HTTP REST requests to API ports.
- Aligned OS hostname resolution in `crates/mtik-core/src/fleet.rs` with Node's `os.hostname()` so AES-256-GCM fleet credentials saved from CLI/TUI decrypt identically inside the Tauri Desktop GUI.
- Added strict regex capture fixes in `crates/mtik-core/src/sanitizer.rs` and resolved Rust 1.98 Clippy lints across all workspace crates.

### Changed
- **Automated Security & Integrity CI (`.github/workflows/codeql.yml`)**:
  - Added GitHub CodeQL analysis (`javascript-typescript` & `actions`), `npm audit --audit-level=moderate`, compiler `unsafe_code = "forbid"` enforcement, and strict Tauri CSP (`style-src 'self'`) verification.
- **Adaptive NOC Studio UI/UX (`apps/desktop`)**:
  - Added Light/Dark theme persistence, **Summary / Engineer** view switcher, responsive 3-state drawer/touch layout, and replaced inline SVG HTML injection with encoded image URIs.
- **Cross-OS Release & Packages**:
  - Bumped all Node, Rust, CLI, MCP, OpenAPI, and Tauri manifests cleanly to `2.0.0`.
  - Standardized all repository documentation (`README.md`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, `AGENTS.md`, and `.agents/skills/mikrotik/`) to **v2.0.0** in 100% English.

## [1.4.0] - 2026-11-09

### Added
- **`mtik login` Diagnostic Command**:
  - Direct authentication and transport health-check command verifying router credentials with real-time latency measurement in milliseconds.
  - Automatically identifies whether Binary API (port 8728/8729) or REST API (port 443/80) is responsive, outputting hardware model, uptime, and RouterOS firmware version.
- **`mtik fix [findingId]` Interactive Remediation**:
  - Guided audit remediation engine implementing an advisory and confirmation-first protocol.
  - Previews pending firewall, service, and routing mutations via visual dry-run diffs (`--dry-run`).
  - Guards all live router mutations under an automated 30-second safe-mode watchdog with rollback verification.
- **Unified Fleet CLI & Direct Router Launcher**:
  - Added smart shell launch shortcut: run `mtik <router-name>` anytime in terminal to launch interactive TUI targeted directly at that router.
  - Extended fleet management commands (`mtik fleet --switch <name>`, `mtik fleet --add`, `mtik fleet --remove`).
- **Offline TUI Mode & Local Studio**:
  - Added `--offline` flag (`mtik tui --offline` or `Ctrl+O` in gateway) enabling PCC calculations, WireGuard client generation, Hotspot captive portals, and configuration linting without requiring any router connection.
  - Editable PCC, WireGuard, and Hotspot form dialogs using strict Zod schema validation.
- **Private Bundle & Artifact Export**:
  - Secure local artifact bundle export with SHA256 checksums and strict permission enforcement (`0700` directories, `0600` private key files). Prevents accidental overwriting of existing paths.

### Fixed
- **RouterOS v7.20+ Binary API Compatibility**:
  - Fixed `!empty` unknown reply packet error (`RosException: Tried to process unknown reply: !empty`) during empty prints on newer RouterOS v7 minor releases.
  - Resolved `UNREGISTEREDTAG` race condition during parallel audits by adding command mutex queuing in `RouterOsBinaryClient` and receiver tag validation.
  - Gracefully handled `unknown parameter` on RouterOS v7 installations where `/ip/service/webserver` lacks `rest-plain`.
- **TUI Gateway Selection & Reactive State**:
  - Initialized gateway directly in saved router select mode when inventory contains stored fleet devices.
  - Fixed form key event handling to preserve reactive state updates and password masking across onboarding dialogs.
- **Audit Engine Fidelity**:
  - Preserved `UNKNOWN` findings and `INCOMPLETE` overall status when audits encounter service failures or ambiguous firewall configurations.
  - Corrected CLI PCC argument parsing to validate integer weights and optional `@gateway` specifications.

### Changed
- **Architectural De-monolithization & Code Hygiene**:
  - Modularized monolithic CLI (`src/cli/index.ts`, previously 1,379 lines) into clean command domains under `src/cli/commands/` (`core.ts`, `network.ts`, `tools.ts`, `server.ts`) and `src/cli/common.ts`, reducing `index.ts` to 66 lines.
  - Modularized monolithic TUI dashboard (`src/tui/dashboard.ts`, previously 1,307 lines) into `dashboard.ts` (758 lines), `gateway-view.ts` (374 lines), and `tab-views.ts` (339 lines).
  - **100% Quality Metric:** Zero files in the repository exceed 800 lines of code.

### Security
- Public HTTP/SSE MCP no longer exposes router or inventory access, including when credentials exist in its environment.
- Local writes default to dry-run and bind interactive approval to the router, reviewed state, operation, and rollback. Raw writes require an explicit recovery script; watchdog arm/readback/disarm failures are reported.
- Enabled TLS verification and private CA support; removed HTTPS downgrade and automatic mutation transport retries.
- Added shared input limits, HTTP body/error handling, Host/Origin checks, and SSE session bounds.
- Expanded recursive secret sanitization and private file permissions; added audit UNKNOWN/INCOMPLETE states and stricter firewall assessment.
- Removed default Hotspot accounts, escaped generated input, and rendered browser linter findings as text.
- Updated MCP SDK to 1.32.2, Zod to 4.6.7, and compatible advisory-related transitive dependencies.

## [1.3.0] - 2026-10-28

### Added
- **RouterOS v7.25+ Security Hardening & DAI Auditing:**
  - **REST API Transport Security (Pillar 2)**: Added audit check for `/ip/service/webserver` cleartext sub-service (`rest-plain=yes`). Warns when unencrypted HTTP REST is enabled and recommends `/ip service webserver set rest-plain=no`.
  - **Dynamic ARP Inspection (DAI) & IP Source Guard (Pillar 9 / MTCSWE)**: Audits bridges with `dhcp-snooping=yes` to ensure `arp-inspection=yes` is enabled in RouterOS v7.25+ to prevent ARP spoofing.
  - **Static Analysis Linter Rules (`RouterOsLinter`)**:
    - `LINT-SEC-05`: Detects `/ip service webserver set rest-plain=yes` cleartext exposure.
    - `LINT-L2-01`: Detects bridge DHCP snooping without Dynamic ARP Inspection (`arp-inspection=yes`).
    - `LINT-SYN-03`: Detects legacy RouterOS v6 BGP peer/instance syntax (`/routing bgp peer|instance`).
  - **Certified Templates Hardening**:
    - `MTCSE`: Integrated `/ip service webserver set rest-plain=no`.
    - `MTCSWE`: Updated bridge template to enable `dhcp-snooping=yes arp-inspection=yes`.
- **Multi-Router Fleet Store & Persistent Management (`src/config/fleet.ts`):**
  - Encrypted multi-router credential storage (`fleet.json`) using AES-256-GCM with machine-unique hardware salt derivation.
  - Zero-credential interactive device onboarding wizard in TUI.
  - Interactive Fleet Switcher dialog (`F` key in TUI) allowing instant switching between managed routers without leaving the dashboard.
- **TUI Robustness & Navigation Improvements:**
  - Normalized readline key events in `src/tui/screen.ts` preventing unhandled exceptions when typing dot (`.`) or symbol keys.
  - Added empty fleet fallback guards with graceful onboarding launch.
- **Strict English Localization Standard:**
  - Standardized all TUI dialogs, help hints, status bars, code comments, and error messages to 100% English.
  - Fully translated GitHub Wiki documentation (`MikroTik-Skill.wiki`) to English.
- **Test Suite Expansion:**
  - Expanded unit tests to **83 passing tests** across 15 suites covering fleet encryption, REST webserver audits, bridge DAI audits, and linter checks.

---

## [1.2.0] - 2026-10-01

### Added
- **Fullscreen Interactive Terminal User Interface (TUI) Dashboard & Wizards:**
  - Implemented zero-dependency ANSI alternate screen buffer manager (`src/tui/screen.ts`) with graceful signal handling (`SIGINT`, `SIGTERM`, `exit`) and terminal state restoration.
  - Dual-pane layout featuring 9-category left sidebar navigation (`System Telemetry`, `10-Pillar Audit`, `Multi-WAN PCC`, `WireGuard Studio`, `Hotspot Studio`, `Traffic Monitor`, `PoE & Fleet`, `Config Linter`, and `Profiles & MCP`).
  - Interactive terminal configuration wizards:
    - **Multi-WAN PCC Calculator**: Step-by-step ratio selector generating certified RouterOS v7 Mangle & FIB rules.
    - **WireGuard Provisioning Studio**: Instant Curve25519 x25519 keypair generation with client `.conf`, router commands, and ASCII QR code.
    - **Captive Hotspot Studio**: 5-in-1 authentication model selector generating HTML5 bundles and walled garden rules.
    - **10-Pillar Security Audit**: One-button interactive audit evaluating live router security posture with severity badges (`CRITICAL`, `WARN`, `PASS`).
  - Visual resource gauges: Real-time ASCII progress meters (`[██████░░░░]`) for CPU load and RAM utilization.
  - Interactive CLI trigger: `mtik tui` / `mtik ui`, with automatic TUI launch when invoking `mtik` without arguments in an interactive TTY.
  - Comprehensive TUI test suite in `test/tui.test.ts` bringing total test coverage to **73 passing tests** across 15 test suites.

### Changed
- **Suite-Wide Rebranding to NetDevOps Toolkit & MCP Server:**
  - Elevated repository positioning from a passive "skill" to a production **NetDevOps Automation Toolkit, MCP Server, and AI Engineering Suite**.
  - Repositioned `.agents/skills/mikrotik/SKILL.md` as **The Brain** (*AI Knowledge & Engineering Engine*).
  - Updated documentation across `README.md`, `package.json`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `public/index.html`.
  - Expanded complete MCP tools table in `README.md` to cover all 22 active tools.
- **Hardware Architecture & Compatibility Matrix Accuracy:**
  - Separated new **MikroTik hEX S Refresh (`E60iUGS`)** (ARM 32-bit, MediaTek EN7562CT Dual-Core 950 MHz, 512MB RAM, 128MB NAND) from legacy **hEX S (`RB760iGS`)** (MMIPS, MT7621A).
  - Documented E60iUGS port layout (ether1 direct CPU vs ether2-5 switch chip HW offload) and `arm32v5` instruction requirements for container images.
- **CI/CD & Actions Workflows:**
  - Automated dependency upgrades: `actions/checkout@v7`, `actions/setup-node@v7`, `softprops/action-gh-release@v3`.
  - Configured dual-registry publishing supporting both `npmjs.com` (`npx mikrotik-skill`) and GitHub Packages (`@ardianryan/mikrotik-skill`).

---

## [1.1.2] - 2026-09-20

### Added
- **Fleet Inventory & Multi-Router Management:**
  - Zero-dependency YAML/JSON inventory parser (`inventory.yml`, `inventory.example.yml`) with environment variable interpolation.
  - Multi-router targeting across profiles and inventory via `mtik devices` / `mtik inventory` CLI and `mikrotik_list_devices` MCP tool.
  - Global `-d, --device <name>` CLI option and MCP `targetDevice` parameter.
- **Hardware & Live Diagnostics Operations:**
  - **PoE Power Management:** `mtik poe` CLI and `mikrotik_manage_poe` MCP tool for inspecting wattage/voltage and power-cycling connected devices.
  - **Live Log Triage:** `mtik logs` CLI and `mikrotik_get_logs` MCP tool with topic filtering (`firewall`, `dhcp`, `warning`, etc.).
  - **CAKE SQM Bufferbloat Queues:** `mtik queue` CLI and `mikrotik_manage_queues` MCP tool for low-latency CAKE queue management.
  - **Wireless Client Telemetry:** `mtik wifi` CLI and `mikrotik_get_wireless_clients` MCP tool supporting both RouterOS v7 `wifi`/`wifiwave2` and legacy wireless packages.
- **NPM Distribution & Automated Publishing Pipeline:**
  - Added dedicated GitHub Actions workflow `.github/workflows/publish.yml` with `workflow_dispatch` and release trigger using `${{ secrets.NPM_TOKEN }}`.
  - Registered `mikrotik-skill` binary alias in `package.json` for zero-setup execution via `npx mikrotik-skill` and `npx mikrotik-skill mcp`.
  - Added CLI `mcp` subcommand for direct STDIO MCP server boot.
- **Enterprise Reference Guides & 3-View Workbench Portal:**
  - Added `fleet-inventory.md`, `poe-power-management.md`, and `log-triage-forensics.md` to `.agents/skills/mikrotik/references/`.
  - Redesigned `public/index.html` into a dark titanium 3-view workbench portal (`#overview`, `#tools`, `#docs`).

---

## [1.1.0] - 2026-09-19

### Added
- **Vercel Serverless Deployment Support:**
  - Added `api/index.ts` and `vercel.json` for 1-click deployment to Vercel.
  - Allows ChatGPT Custom GPT Actions to communicate directly with MikroTik routers via HTTPS.
- **HTTP & OpenAPI Gateway Engine:**
  - Implemented `MikroTikHttpServer` (`src/server/http.ts`) using native Node.js HTTP server.
  - Implemented `OpenApiGenerator` (`src/server/openapi.ts`) generating OpenAPI 3.1.0 schema for ChatGPT Actions.
  - CLI command `mtik serve [--port 3000] [--token <secret>]` to run local gateway.
  - CLI command `mtik openapi [-o schema.json] [-u <url>]` to export OpenAPI 3.1.0 specification.
  - Bearer Token authentication (`MTIK_API_KEY` or `Authorization: Bearer <token>`) to protect router endpoints when exposed over the internet.
- **10-Track MikroTik Certified Engineer Curricula Alignment:**
  - Full reference runbooks and templates covering all 10 official certification tracks:
    - **MTCNA** (Network Associate): System health, watchdog, sanitized backup, DHCP snooping.
    - **MTCRE** (Routing Engineer): Policy-Based Routing (PBR) and recursive failover with Virtual SLA.
    - **MTCINE** (Inter-Networking Engineer): MPLS LDP loopback, transparent VPLS, and multi-tenant VRF.
    - **MTCTCE** (Traffic Control Engineer): Packet flow pipeline, Conntrack states, 4-tier Mangle, CAKE QoS.
    - **MTCSWE** (Switching Engineer): LACP 802.3ad bonding, IGMP/MLD snooping, port isolation, HW MSTP.
    - **MTCSE** (Security Engineer): 10-Pillar Security Audit, MAC-server isolation, DoH Root CA trust.
    - **MTCIPv6E** (IPv6 Engineer): DHCPv6-PD prefix delegation, SLAAC discovery, RFC 4890 ICMPv6 filter.
    - **MTCUME** (User Management Engineer): User Manager v7 local RADIUS, dynamic 802.1X VLANs, Hotspot.
    - **MTCEWE** (Enterprise Wireless Engineer): Wi-Fi 6 (802.11ax), central CAPsMAN v2, 802.11r/k/v roaming.
    - **MTCWE** (Wireless Engineer): Standalone Wi-Fi 6 AP, frequency planning, regulatory compliance.
  - Reference runbook `cli-rest-complete-reference.md` covering complete RouterOS v7 CLI menus and REST endpoints.
- **ChatGPT & Claude.ai Web AI Copy-Paste Workflow:**
  - CLI command `mtik prompt [-o file.md]` and MCP tool `mikrotik_get_chat_prompt`.
  - Enforces 1-click copy-pasteable contiguous `routeros` script blocks with `#` comments and safe-mode warnings.
- **Security Auditor Expanded to 10 Pillars:**
  - Added `F-08` (IPv6 Firewall Absence), `F-09` (Bridge Loop Protection / STP), and `F-10` (Conntrack Transit Integrity).

---

## [1.0.2] - 2026-09-18

### Added
- **Docker Microservices Management (`mtik container`):**
  - Inspect, start, stop, and restart containerized workloads (AdGuard Home, Tailscale, Cloudflare Tunnel) on RouterOS v7.
- **DNS Adblocker Feeds (`mtik adlist`):**
  - Query, reload, and verify network-wide adblocker domain lists in RouterOS v7.
- **Real-Time Interface Bandwidth Monitor (`mtik monitor`):**
  - Interactive terminal dashboard tracking RX/TX throughput across WAN and LAN interfaces.

---

## [1.0.1] - 2026-09-17

### Added
- **Dual-Transport Connection Manager:**
  - Primary transport via RouterOS v7 REST API (HTTPS/HTTP).
  - Automatic fallback to Native RouterOS API (Port 8728 / 8729 SSL).
- **30-Second Safe-Mode Watchdog:**
  - Automatic `/system schedule` rollback armed before mutations, automatically disarmed upon heartbeat confirmation.
- **Configuration Sanitizer (`mtik backup --sanitize`):**
  - Deep redaction of MAC addresses, serial numbers, passwords, preshared keys, and VPN identifiers.

---

## [1.0.0] - 2026-09-16

### Initial Release
- **Deterministic 4-Tier Mangle Order Engine.**
- **7-Pillar Security Audit Engine.**
- **Model Context Protocol (MCP) Server (`mtik-mcp`)** for Antigravity, Cursor, Claude Desktop, and Windsurf IDEs.
- **Strict TypeScript Types & Comprehensive Automated Test Suite.**
