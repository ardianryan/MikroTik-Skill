```text
  MMM      MMM       KKK                          TTTTTTTTTTT      KKK
  MMMM    MMMM       KKK                          TTTTTTTTTTT      KKK
  MMM MMMM MMM  III  KKK  KKK  RRRRRR     OOOOOO      TTT     III  KKK  KKK
  MMM  MM  MMM  III  KKKKK     RRR  RRR  OOO  OOO     TTT     III  KKKKK
  MMM      MMM  III  KKK KKK   RRRRRR    OOO  OOO     TTT     III  KKK KKK
  MMM      MMM  III  KKK  KKK  RRR  RRR   OOOOOO      TTT     III  KKK  KKK

  MikroTik NetDevOps v2.0 — Pure-Rust Desktop GUI, Guided-to-Pro TUI, CLI & MCP Suite
```

# MikroTik NetDevOps v2.0 — Desktop GUI, Guided-to-Pro TUI, CLI & MCP Server

[![CI](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/ci.yml/badge.svg)](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/ci.yml)
[![CodeQL & Integrity](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/codeql.yml/badge.svg)](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/codeql.yml)
[![Release Build](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/desktop-release.yml/badge.svg)](https://github.com/ardianryan/MikroTik-Skill/actions/workflows/desktop-release.yml)
[![Version](https://img.shields.io/badge/version-2.0.0-d97706.svg)](./CHANGELOG.md)
[![Target](https://img.shields.io/badge/RouterOS-v7.x_Only-red.svg)](https://mikrotik.com/)
[![Rust Core](https://img.shields.io/badge/Rust-mtik--core-orange.svg)](./crates/mtik-core)
[![Unsafe Rust](https://img.shields.io/badge/unsafe__code-forbid-10b981.svg)](./crates/mtik-core/Cargo.toml)
[![CSP](https://img.shields.io/badge/Tauri_CSP-Strict-10b981.svg)](./apps/desktop/src-tauri/tauri.conf.json)
[![Desktop](https://img.shields.io/badge/Desktop-Tauri_v2-blue.svg)](./apps/desktop)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20.0.0-brightgreen.svg)](https://nodejs.org/)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPLv3-blue.svg)](./LICENSE)

> **MikroTik NetDevOps v2.0** is an engineering-grade automation platform, cross-platform native **Desktop GUI** (`.exe`, `.dmg`, `.AppImage`, `.deb`), interactive **Terminal UI (TUI)**, **CLI (`mtik`)**, and **Model Context Protocol (MCP) Server (`mtik-mcp`)** purpose-built for **MikroTik RouterOS v7**.  
> Authored by **Ardian Ryan** (<me@ardianryan.com>) to eliminate configuration lockouts, automate multi-WAN PCC balancing and failure diagnostics, and bring full Winbox 1:1 menu control alongside beginner-friendly NOC workflows.

---

## Table of Contents

1. [What Is New in v2.0](#what-is-new-in-v20)
2. [Three Ways to Operate Your Fleet](#three-ways-to-operate-your-fleet)
3. [Safety, Encryption & Guarded Execution Model](#safety-encryption--guarded-execution-model)
4. [Architecture Overview](#architecture-overview)
5. [Installation (Git-First & Native Desktop)](#installation-git-first--native-desktop)
6. [Desktop GUI Guide (Adaptive NOC Studio + Winbox Explorer)](#desktop-gui-guide-adaptive-noc-studio--winbox-explorer)
7. [Terminal UI (`mtik`) & CLI Reference](#terminal-ui-mtik--cli-reference)
8. [AI Agent Integration (`mtik-mcp` & OpenAPI)](#ai-agent-integration-mtik-mcp--openapi)
9. [Enterprise Runbooks & Knowledge Engine](#enterprise-runbooks--knowledge-engine)
10. [Hardware Targets & Compatibility](#hardware-targets--compatibility)
11. [Development, Verification & Parity Testing](#development-verification--parity-testing)
12. [Security Reporting & License](#security-reporting--license)

---

## What Is New in v2.0

| Milestone | Description |
| :--- | :--- |
| **Pure-Rust `mtik-core` Engine** | Zero-Node Rust core ([crates/mtik-core](./crates/mtik-core)) implementing REST API (`443`/`80`), native MikroTik Binary API (`8728`/`8729` TLS), MNDP UDP `5678` LAN discovery, AES-256-GCM fleet storage, 30s Safe-Mode Watchdog, Quick Rollback, NOC Doctor, Audit, PCC, WireGuard QR, Hotspot, and `.rsc` Linter. |
| **Native Tauri v2 Desktop GUI** | Ultra-light native desktop app (`5.6 MiB` `.dmg` / zero bundled Node.js runtime) featuring **Gateway & MNDP**, **Easy NOC Mode**, **Winbox 1:1 Pro Mode**, and a `Ctrl+K` (`Cmd+K`) Command Palette ([apps/desktop](./apps/desktop)). |
| **Full Winbox 1:1 Explorer + Universal `/rest/...`** | Both TUI (`[w]`) and Desktop GUI expose 27+ curated Winbox menus plus an open Universal `/rest/...` CRUD path bar with table filtering, row inspection, Ping, and Torch diagnostics. |
| **NOC Doctor & Failure Triage** | Inspects CPU/RAM/thermal sensors, interface link-downs, Netwatch outages, stale WireGuard handshakes, stopped containers, IP/ARP issues, and router critical logs — explaining both **Plain Impact** (Junior NOC) and **Technical Root Cause** (Senior NOC) with one-click Guarded Fixes. |
| **Quick Rollback Journal** | Records reversible snapshots of every guarded write in `~/.mikrotik-skill/rollback-journal.json` for one-click undo under a 30-second scheduler watchdog. |
| **MNDP Layer-2 Discovery** | Native UDP `5678` broadcast listener (`mtik neighbors`, TUI Gateway `[m]`, Desktop **Scan LAN Neighbors**) matching Winbox neighbor discovery. |
| **Git-First Zero-Token Workflow** | Install via `./install.sh` and upgrade via `mtik update` directly from Git — zero npm auth tokens or `npx` wrappers required. |
| **Cross-OS Release CI** | Automated GitHub Actions pipeline ([desktop-release.yml](./.github/workflows/desktop-release.yml)) producing signed-ready `.exe`, `.msi`, `.dmg`, `.app`, `.AppImage`, and `.deb` bundles. |

---

## Three Ways to Operate Your Fleet

1. **Native Desktop GUI (`MikroTik NetDevOps Desktop`)**  
   Switch dynamically between **Easy NOC Mode** (diagnostics, live traffic, guided wizards, rollback) and **Winbox 1:1 Pro Mode** (hierarchical menu tree, multi-tab workspace, row inspector, live Ping & Torch).
2. **Fullscreen Interactive TUI & CLI (`mtik`)**  
   Fast keyboard-driven NOC workstation over SSH or local terminal (`mtik` / `mtik tui`), offline generator studio (`mtik tui --offline`), and scriptable automation commands (`mtik doctor`, `mtik audit`, `mtik rollback`, `mtik pcc`, `mtik winbox`).
3. **Model Context Protocol Server (`mtik-mcp`) & AI Knowledge Suite**  
   Grounds Cursor, Claude Desktop, Antigravity, Windsurf, and Cline with 26 local MCP tools (`stdio` JSON-RPC) plus 22 specialized RouterOS v7 engineering runbooks in [`.agents/skills/mikrotik/`](./.agents/skills/mikrotik/SKILL.md).

---

## Safety, Encryption & Guarded Execution Model

Every component of **MikroTik NetDevOps v2.0** enforces strict safety invariants across CLI, TUI, Desktop GUI, and MCP:

- **Confirmation-First Mutations (No Blind Writes):** CLI writes default to `--dry-run`. Live changes require `--apply`, explicit reason/finding context, interactive human approval, and a reviewable diff preview. Desktop GUI opens a **Guarded Safe-Mode Preview** modal displaying exact forward and recovery commands before any write executes.
- **30-Second Safe-Mode Watchdog:** Prior to running configuration changes, the engine reads `/system/clock`, computes `router_time + 30s`, creates and reads back a temporary `/system/scheduler` recovery job (`mtik_watchdog_*`), applies the change, verifies router reachability, and disarms the scheduler only after post-flight confirmation succeeds. If connectivity drops, the router executes the recovery command automatically.
- **Quick Rollback Journal:** Applied changes record forward/reverse commands to `~/.mikrotik-skill/rollback-journal.json`, enabling instant recovery via `mtik rollback` or Desktop **Quick Rollback Journal**.
- **Shared AES-256-GCM Fleet Store:** Credentials stored in `~/.mikrotik-skill/fleet.json` are encrypted using AES-256-GCM with host/user-derived key material (`os.hostname()` + username). Node CLI/TUI and Pure-Rust Desktop GUI read and write the exact same fleet store transparently.
- **TLS Strictness & Zero Downgrade:** HTTPS (`443`) and Binary API-SSL (`8729`) enforce certificate verification with optional custom CA bundles via `ROUTEROS_CA_FILE`. Plaintext HTTP (`80`) and Binary API (`8728`) require explicit opt-in (`useSsl: false`), and TLS failures never silently downgrade.
- **Recursive Secret Redaction:** Passwords, passphrases, WireGuard private keys, shared secrets, API tokens, MAC addresses (`XX:XX:XX:XX:XX:XX`), and serial numbers are automatically masked in diagnostics, audit logs, error banners, and sanitized exports (`mtik backup --sanitize`).
- **Public HTTP MCP Isolation:** The remote/HTTP MCP surface serves read-only knowledge, generators, linters, and sanitizers only — it never opens router connections or reads local credentials.
- **Automated Static Security & Memory Safety Integrity:**
  - **GitHub CodeQL SAST & Supply Chain Audit:** [codeql.yml](./.github/workflows/codeql.yml) runs weekly and per-commit CodeQL scanning (`javascript-typescript` & `actions`), `npm audit --audit-level=moderate`, and dependency install isolation (`--ignore-scripts`).
  - **Memory-Safe Rust Core (`unsafe_code = "forbid"`):** [crates/mtik-core/Cargo.toml](./crates/mtik-core/Cargo.toml) enforces compiler-verified zero `unsafe` blocks, backed by `rust-anything` equivalence checks across `2,999` recorded safety test vectors.
  - **Strict Tauri Desktop CSP:** [tauri.conf.json](./apps/desktop/src-tauri/tauri.conf.json) enforces `default-src 'self'; img-src 'self' data:; style-src 'self'` with zero `'unsafe-inline'` styles and zero `dangerouslySetInnerHTML` sinks.

---

## Architecture Overview

```mermaid
flowchart TD
    subgraph UI ["User & AI Interfaces (v2.0)"]
        D["Desktop GUI (Tauri v2 + Preact)\nEasy NOC <-> Winbox 1:1 Pro"]
        T["Terminal UI & CLI (mtik)\nNoob-to-Pro TUI + Automation"]
        M["AI IDEs & Agents (mtik-mcp)\nCursor, Claude, Antigravity, Windsurf"]
    end

    subgraph Core ["Dual Runtime Core"]
        RC["Pure-Rust Engine (crates/mtik-core)\nREST + Binary API + MNDP + Watchdog + Audits"]
        TS["TypeScript NetDevOps Engine (src/)\nClient + Safety + TUI + CLI + MCP"]
        RS["rust-anything Parity Gate (rust/safety-rs)\n2,999 Recorded Cases Verified"]
    end

    subgraph Router ["MikroTik RouterOS v7 Hardware"]
        R1["REST API (:443 HTTPS / :80 HTTP)"]
        R2["Native Binary API (:8729 SSL / :8728 TCP)"]
        R3["MNDP Neighbor Discovery (UDP :5678)"]
    end

    D --> RC
    T --> TS
    M --> TS
    TS -. Parity Gate .-> RS

    RC --> R1
    RC --> R2
    RC --> R3
    TS --> R1
    TS --> R2
    TS --> R3
```

### Repository Layout

| Directory | Responsibility |
| :--- | :--- |
| [crates/mtik-core/](./crates/mtik-core) | Pure-Rust core engine (REST client, Binary API `8728`/`8729` protocol, MNDP `UDP 5678`, AES-256 fleet store, NOC Doctor, Auditor, Winbox CRUD, PCC, WireGuard QR, Hotspot, Linter, Watchdog, Rollback). |
| [apps/desktop/](./apps/desktop) | Cross-platform Tauri v2 Desktop GUI (Rust IPC wrapper in `src-tauri/` + Preact/TypeScript Dual-Mode UI in `src/`). |
| [rust/safety-rs/](./rust/safety-rs) | Verified N-API Rust port of core safety functions generated and checked with `rust-anything`. |
| [src/client/](./src/client) | TypeScript transport layer (`rest-client.ts`, `binary-client.ts`, `connection-manager.ts`, `mndp.ts`). |
| [src/safety/](./src/safety) | Validation, 4-tier Mangle ordering, 10-Pillar Security Auditor, NOC Doctor, Quick Rollback Journal, Winbox catalog, Watchdog, Sanitizer. |
| [src/tui/](./src/tui) | Zero-dependency ANSI fullscreen TUI dashboard, Winbox 1:1 explorer, NOC views, Command Palette, wizards. |
| [src/cli/](./src/cli) | Commander.js CLI dispatcher (`core.ts`, `network.ts`, `noc.ts`, `tools.ts`, `server.ts`). |
| [src/mcp/](./src/mcp) | Local stdio MCP server (`mtik-mcp`) and IDE configuration installer. |
| [.agents/skills/mikrotik/](./.agents/skills/mikrotik) | RouterOS v7 AI Knowledge Engine (`SKILL.md` + 22 specialized certification/architecture runbooks). |

---

## Installation (Git-First & Native Desktop)

### Prerequisites
- **For CLI / TUI / MCP:** Node.js `>= 20.0.0` and Git.
- **For Building Desktop GUI from Source:** Rust stable toolchain (`rustc`/`cargo`) plus OS native webview dependencies (Xcode Command Line Tools on macOS; WebKit2GTK on Linux; MSVC + WebView2 on Windows).
- **Target Router:** MikroTik RouterOS `v7.1+` with REST API (`www`/`www-ssl`) or Binary API (`api`/`api-ssl`) enabled (offline tools work without a router).

### Option A: One-Step Git CLI/TUI/MCP Installer (Recommended)

```bash
git clone https://github.com/ardianryan/MikroTik-Skill.git
cd MikroTik-Skill
chmod +x install.sh && ./install.sh

# Launch interactive TUI
mtik

# Update anytime straight from Git (no npm tokens needed)
mtik update
```

### Option B: Direct Global Git Install

```bash
npm install -g git+https://github.com/ardianryan/MikroTik-Skill.git

mtik status
mtik doctor
mtik audit
```

### Option C: Native Desktop GUI (`.exe`, `.dmg`, `.AppImage`, `.deb`)

Build or launch the standalone Tauri v2 app backed by `mtik-core`:

```bash
# Install frontend deps and launch live desktop development window
npm --prefix apps/desktop install
npm --prefix apps/desktop run tauri dev

# Build production native bundle for your OS (.dmg/.app, .exe/.msi, .AppImage/.deb)
npm --prefix apps/desktop run tauri build
```

Prebuilt installers across **Windows**, **macOS (Apple Silicon / Intel)**, and **Linux** are built automatically by GitHub Actions in [desktop-release.yml](./.github/workflows/desktop-release.yml) whenever a release tag (`v*`) is pushed or dispatched.

> [!NOTE]
> **First-Launch on macOS & Windows (Open-Source Unsigned Releases):**  
> Until Apple Developer Notarization secrets (`APPLE_CERTIFICATE`, `APPLE_ID`, `APPLE_TEAM_ID`) are configured in repository secrets, browsers attach macOS `com.apple.quarantine` to downloaded `.dmg` files, which causes Finder on Apple Silicon to display *"is damaged and can't be opened"*. After dragging `MikroTik NetDevOps.app` into `/Applications`, clear the browser quarantine attribute once:
> ```bash
> xattr -cr "/Applications/MikroTik NetDevOps.app"
> ```
> On Windows SmartScreen, choose **More info -> Run anyway**. Local source builds (`npm --prefix apps/desktop run tauri build`) are unaffected.

### Credential Configuration (`.env` Optional)

You can onboard routers interactively in Desktop/TUI Gateway (saved encrypted to `~/.mikrotik-skill/fleet.json`), or set environment variables in `.env`:

```env
ROUTEROS_HOST=192.168.88.1
ROUTEROS_USER=admin
ROUTEROS_PASSWORD=your_secure_password

# Transport selection: HTTPS REST (443), HTTP REST (80), Binary API (8728), or Binary API-SSL (8729)
ROUTEROS_REST_PORT=443
ROUTEROS_USE_SSL=true
ROUTEROS_API_PORT=8728
ROUTEROS_API_SSL_PORT=8729
ROUTEROS_CA_FILE=/path/to/private-ca.pem
```

---

## Desktop GUI Guide (Adaptive NOC Studio + Winbox Explorer)

Launch `MikroTik NetDevOps` to switch between three integrated workspaces from the top bar (plus **`Summary` / `Engineer`** detail toggle, **`Light` / `Dark`** theme toggle, and **`Ctrl+K` / `Cmd+K`** Quick Search):

1. **Routers & LAN**
   - Manage your AES-256-GCM encrypted router fleet (`~/.mikrotik-skill/fleet.json`), supporting HTTPS/HTTP REST and Binary API (`8728`/`8729` TLS).
   - Run **Scan Local Network** to listen on UDP port `5678` for Winbox-style MNDP broadcasts and populate router profiles automatically.
2. **Diagnostics & Tools**
   - **System Health:** Live sweep reporting CPU, memory, thermal sensors, active ports, Netwatch outages, stale WireGuard handshakes, containers, and router error logs with guarded one-click fixes.
   - **Security Check:** Automated audit for open DNS resolvers, exposed services, firewall filters, IPv6 parity, cleartext REST (`rest-plain=yes`), and Bridge DHCP Snooping + Dynamic ARP Inspection (DAI).
   - **Live Traffic:** Real-time RX/TX interface polling with direct jump to Winbox inspection.
   - **Configuration Tools:** Offline Dual-WAN Balancer (`ISP1`/`ISP2`), Curve25519 WireGuard + QR provisioner, Captive Hotspot Portal generator, and RouterOS `.rsc` Script Checker.
   - **Undo History:** Chronological change log with one-click Safe-Mode rollback.
3. **Winbox Explorer**
   - Collapsible sidebar (auto-collapses to a drawer on compact screens) spanning 27+ Winbox menus (`Interfaces`, `Bridge`, `IP`, `Routing`, `PPP`, `System`, `Queues`, `Tools`, `Logs & Net`) plus a custom `/ip/...` path bar for any RouterOS v7 menu.
   - Multi-tab workspace including dedicated **Ping & Torch** diagnostics, table filtering, entry inspector, inline create/edit/enable/disable/delete, and **30s Safe-Mode Watchdog** review modal.

---

## Terminal UI (`mtik`) & CLI Reference

### TUI Interactive Navigation
Run `mtik` or `mtik tui` (or `mtik tui <profile-name>` / `mtik tui --offline`):

- `1`–`9` / Tab bar: Telemetry, 10-Pillar Audit, Multi-WAN PCC, WireGuard Studio, Hotspot Studio, Live Traffic, PoE & Fleet, Config Linter, Profiles & MCP.
- `[d]`: NOC Doctor & System Error Logs.
- `[w]`: Fullscreen Winbox 1:1 Menu Explorer & CRUD.
- `[u]`: Quick Rollback Journal & Undo.
- `[m]` / `[3]` (Gateway): Scan MNDP UDP `5678` LAN Neighbors.
- `/` or `Ctrl+K`: Command Palette.
- `?`: Context Help & Legend.

### CLI Subcommand Reference

```bash
# Fleet, Discovery & Connection
mtik login                           # Authenticate, detect REST vs Binary API, measure latency
mtik test                            # Test active router connectivity
mtik status                          # CPU, memory, uptime, DHCP leases, interface state
mtik neighbors                       # Listen on MNDP UDP 5678 for LAN MikroTik devices
mtik fleet --list                    # List saved AES-256 router profiles
mtik fleet --add                     # Interactively encrypt & add a router profile
mtik use <name>                      # Switch active router profile
mtik devices                         # Inspect YAML/JSON inventory devices

# Diagnostics, Remediation & Rollback
mtik doctor                          # Full NOC failure sweep, log triage & safe-fix suggestions
mtik audit                           # Run 10-Pillar Security Audit
mtik fix [findingId]                 # Preview & apply audit remediation with 30s watchdog
mtik rollback [id]                   # Inspect journal or roll back a previous change
mtik monitor                         # Live terminal interface RX/TX monitor
mtik ping <target>                   # Execute ICMP ping directly from router
mtik torch <interface>               # Capture live traffic flows on router interface
mtik logs --topic firewall --limit 50

# Routing, Firewall, Interfaces & Hardware
mtik mangle                          # Inspect firewall mangle 4-tier hierarchy
mtik route-force --ip <ip> --table to_ISP1 --dry-run
mtik lease                           # Inspect or reserve DHCP leases
mtik queue --cake --target 192.168.88.0/24 --upload 50M --download 100M
mtik poe --cycle ether5              # Inspect PoE wattage or power-cycle port
mtik wifi                            # Inspect active wireless clients and RSSI
mtik wg                              # Inspect WireGuard interfaces and peer handshakes
mtik netwatch                        # Inspect Netwatch host status
mtik container                       # Manage RouterOS v7 containers
mtik adlist                          # Inspect DNS adblocker feeds

# Offline Generators, Linter, REST & Updates
mtik pcc --wans "ISP1=2@192.0.2.1,ISP2=1@198.51.100.1" --lan bridge-lan
mtik wireguard --name laptop --ip 10.10.0.2/32 --endpoint vpn.example.com:13231 --server-pubkey "<key>" --output laptop.conf
mtik hotspot --model voucher --venue "Guest Lounge" --no-trial
mtik lint /path/to/config.rsc        # Static security & RouterOS v7 syntax linter
mtik migrate-filter /path/to/v6.rsc  # Convert legacy v6 routing filters to v7
mtik template mtcswe --output out.rsc
mtik backup --sanitize               # Export secret-redacted backup JSON
mtik rest GET /ip/address            # Direct RouterOS REST API read
mtik --reason "Maintenance" --rollback "<undo>" exec "<script>"
mtik update                          # Pull latest v2.x changes via Git and rebuild
mtik install-mcp --target all --global
mtik prompt -o mikrotik-prompt.md    # Export system instructions for Web AI
```

---

## AI Agent Integration (`mtik-mcp` & OpenAPI)

Configure your IDE cleanly using the Git-installed global binary (`mtik-mcp`) via `mtik install-mcp --target all --global`:

```json
{
  "mcpServers": {
    "mikrotik": {
      "command": "mtik-mcp",
      "args": [],
      "env": {
        "ROUTEROS_HOST": "192.168.88.1",
        "ROUTEROS_USER": "admin",
        "ROUTEROS_PASSWORD": "your_secure_password",
        "ROUTEROS_REST_PORT": "443",
        "ROUTEROS_USE_SSL": "true"
      }
    }
  }
}
```

### Registered Local MCP Tools (26 Tools)

| Tool | Category | Scope / Description |
| :--- | :--- | :--- |
| `mikrotik_test_connection` | Diagnostics | Verify REST/Binary API reachability and measure round-trip latency. |
| `mikrotik_get_system_status` | Telemetry | Retrieve board model, firmware, CPU/RAM load, uptime, and leases. |
| `mikrotik_noc_diagnose` | Diagnostics | Execute NOC Doctor sweep across interfaces, Netwatch, WG peers, containers, logs. |
| `mikrotik_audit_security` | Security | Run the 10-Pillar Security Audit with severity ratings and remediation commands. |
| `mikrotik_list_mangle` | Traffic Control | Inspect mangle rules against the strict 4-tier ordering engine. |
| `mikrotik_force_routing` | Routing | Route client traffic through `to_ISP1`/`to_ISP2` via dry-run and 30s watchdog. |
| `mikrotik_list_rollback_points` | Safety | Inspect stored Quick Rollback Journal entries. |
| `mikrotik_manage_dhcp_lease` | IP Services | Query and reserve static DHCP leases. |
| `mikrotik_manage_container` | Microservices | Inspect or restart `/container` services. |
| `mikrotik_get_adlist_status` | DNS Security | Query `/ip/dns/adlist` rules and hit counts. |
| `mikrotik_manage_poe` | Hardware | Inspect PoE telemetry and cycle PoE ports safely. |
| `mikrotik_manage_queues` | QoS | Deploy CAKE / FQ-CoDel queue policies. |
| `mikrotik_get_wireless_clients` | Wireless | Query `/interface/wifi/registration-table` metrics. |
| `mikrotik_get_wireguard_peers` | VPN | Inspect WireGuard interfaces and last-handshake telemetry. |
| `mikrotik_get_logs` | Forensics | Filter router logs by topic and limit. |
| `mikrotik_list_devices` | Fleet | List routers configured in fleet store and YAML inventory. |
| `mikrotik_execute_command` | Execution | Preview RouterOS scripts; apply locally only with elicitation and explicit rollback. |
| `mikrotik_rest_query` | REST Client | Query RouterOS `/rest/<path>` endpoints (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`). |
| `mikrotik_export_sanitized_config` | Safety | Redact MACs, serials, passwords, and secrets from router exports. |
| `mikrotik_calculate_pcc` | Offline Tool | Generate weighted asymmetric Multi-WAN PCC & FIB scripts. |
| `mikrotik_provision_wireguard` | Offline Tool | Create Curve25519 keys, `.conf`, router commands, and QR codes. |
| `mikrotik_generate_hotspot_portal` | Offline Tool | Build responsive HTML5 captive portals (`voucher`, `trial`, `user-pass`, `hybrid`). |
| `mikrotik_migrate_filter` | Offline Tool | Migrate RouterOS v6 routing filters to v7 syntax. |
| `mikrotik_lint_config` | Offline Tool | Static security & RouterOS v7 syntax analyzer for `.rsc` scripts. |
| `mikrotik_generate_template` | Knowledge | Output certified configurations across 10 MikroTik certification tracks. |
| `mikrotik_get_chat_prompt` | Knowledge | Retrieve system instructions for ChatGPT Custom GPT / Claude Projects. |

> [!NOTE]
> The hosted HTTP/SSE knowledge gateway (`mtik serve` / `https://mikrotik-skill.vercel.app`) exposes read-only offline tools (`mikrotik_generate_template`, `mikrotik_get_chat_prompt`, `mikrotik_sanitize_config`, `mikrotik_validate_routing_mark`, `mikrotik_calculate_pcc`, `mikrotik_provision_wireguard`, `mikrotik_migrate_filter`, `mikrotik_lint_config`, `mikrotik_generate_hotspot_portal`) and never touches router credentials.

---

## Enterprise Runbooks & Knowledge Engine

22 modular engineering runbooks reside under [`.agents/skills/mikrotik/references/`](./.agents/skills/mikrotik/references/):

| Runbook | Focus Area |
| :--- | :--- |
| [cli-rest-complete-reference.md](./.agents/skills/mikrotik/references/cli-rest-complete-reference.md) | Complete RouterOS v7 CLI and REST API mapping. |
| [enterprise-routing-ospf-bgp.md](./.agents/skills/mikrotik/references/enterprise-routing-ospf-bgp.md) | RouterOS v7 OSPFv2/v3 and `/routing bgp connection` templates. |
| [mtcswe-advanced-switching.md](./.agents/skills/mikrotik/references/mtcswe-advanced-switching.md) | VLAN filtering, hardware offload, RSTP, DHCP snooping & DAI. |
| [mtcine-mpls-vpls-vrf.md](./.agents/skills/mikrotik/references/mtcine-mpls-vpls-vrf.md) | L3VPN VRFs, MPLS LDP, and VPLS tunnels. |
| [mtcewe-enterprise-wifi.md](./.agents/skills/mikrotik/references/mtcewe-enterprise-wifi.md) | Wi-Fi 6 (`/interface wifi`), CAPsMAN v2, and roaming profiles. |
| [qos-cake.md](./.agents/skills/mikrotik/references/qos-cake.md) | CAKE / FQ-CoDel anti-bufferbloat queuing & FastTrack exemption. |
| [wireguard-vpn.md](./.agents/skills/mikrotik/references/wireguard-vpn.md) | Zero-trust Curve25519 WireGuard tunnels and MTU/MSS tuning. |
| [hotspot-portal.md](./.agents/skills/mikrotik/references/hotspot-portal.md) | Mobile-first HTML5 captive portal & Walled Garden architectures. |
| [hardware-switch-matrix.md](./.agents/skills/mikrotik/references/hardware-switch-matrix.md) | Switch chip block diagrams (`E60iUGS`, `E50UG`, `RB1100AHx4`, `RB760iGS`). |
| [log-triage-forensics.md](./.agents/skills/mikrotik/references/log-triage-forensics.md) | Systematic log triage and attack pattern identification. |

---

## Hardware Targets & Compatibility

The repository targets **RouterOS v7.1+** across ARM, ARM64, x86/CHR, and MMIPS platforms:

| Device Model | Part Number | CPU & Architecture | Memory / Storage | Primary Transports |
| :--- | :--- | :--- | :--- | :--- |
| **MikroTik hEX S (Refresh)** | `E60iUGS` | **ARM 32-bit** (EN7562CT Dual-Core 950 MHz) | 512 MB / 128 MB | Binary API (`8728`/`8729`) & REST (`443`/`80`) |
| **MikroTik hEX Refresh** | `E50UG` | **ARM64** (EN7562CT Dual-Core 950 MHz) | 512 MB / 128 MB | Binary API (`8728`/`8729`) & REST (`443`/`80`) |
| **MikroTik RB1100AHx4** | `RB1100AHx4` | **ARM 32-bit** (Annapurna AL21400 Quad-Core 1.4 GHz) | 1 GB / 128 MB | Binary API (`8728`/`8729`) & REST (`443`/`80`) |
| **MikroTik hEX S (Legacy)** | `RB760iGS` | **MMIPS** (MT7621A Dual-Core 880 MHz) | 256 MB / 16 MB | Binary API (`8728`/`8729`) & REST (`443`/`80`) |

> [!TIP]
> **`E60iUGS` Container & Switching Notes:** Ports `ether2`–`ether5` attach to the EN7562CT switch chip with L2 Hardware Offload (`hw=yes`), while `ether1` connects directly to the CPU. Docker images on `E60iUGS` must target `linux/arm/v5` (`arm32v5`) to avoid illegal instruction traps.

---

## Development, Verification & Parity Testing

Run the full cross-language verification suites locally:

```bash
# 1. TypeScript typechecking, compilation, and unit/TUI tests
npm run typecheck
npm run build
npm test

# 2. Pure-Rust core unit tests and strict Clippy lints
cargo test -p mtik-core
cargo clippy -p mtik-core -- -D warnings

# 3. Verified TS <-> Rust behavioral parity gate
rust-anything gate rust/safety-rs

# 4. Tauri v2 Desktop frontend build & Rust backend lints
npm --prefix apps/desktop run build
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings

# 5. Bundle native desktop installer for local OS
npm --prefix apps/desktop run tauri build
```

---

## Security Reporting & License

- **Security Disclosures:** Report vulnerabilities privately to **Ardian Ryan** at **[me@ardianryan.com](mailto:me@ardianryan.com)**. See [SECURITY.md](./SECURITY.md) for disclosure protocols and security boundaries.
- **Contributing:** See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- **License:** Distributed under the **[GNU General Public License v3.0 (GPL-3.0)](./LICENSE)**. Copyright (c) 2026 Ardian Ryan.
