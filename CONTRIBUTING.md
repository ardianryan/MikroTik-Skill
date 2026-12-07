# Contributing to MikroTik NetDevOps Toolkit v2.0 & Desktop GUI

Thank you for contributing to **MikroTik NetDevOps v2.0** — the cross-platform Tauri v2 Desktop GUI, Guided-to-Pro Terminal UI (`mtik`), Model Context Protocol server (`mtik-mcp`), Pure-Rust `mtik-core` engine, and RouterOS v7 AI engineering suite.

## Project Context
This project was authored by **Ardian Ryan** (<me@ardianryan.com>) to streamline network operations, multi-WAN load balancing, automated security auditing, and safe rule deployment on MikroTik RouterOS v7 devices. It is open-sourced to provide a reliable, modular, and safe foundation for network engineers and AI agent tool calling via the Model Context Protocol (MCP) and CLI.

## Development Setup

1. **Clone and install cleanly via Git (zero npm tokens required):**
   ```bash
   git clone https://github.com/ardianryan/MikroTik-Skill.git
   cd MikroTik-Skill
   npm ci --ignore-scripts
   ```

2. **Use offline tools first:**
   ```bash
   npm run mtik -- tui --offline
   ```
   Offline linting, PCC generation, WireGuard keygen, and Hotspot portal building require no router or `.env`. Tests must use dummy credentials and temporary HOME/work directories. Never point automated verification at production routers or your personal `~/.mikrotik-skill/` store.

3. **Run Node/TypeScript, Rust Core, and Desktop GUI verification:**
   ```bash
   # TypeScript suite (typecheck, build, and 137 unit tests)
   npm run typecheck && npm run build && npm test

   # Pure Rust core unit tests and strict Clippy lints
   cargo test -p mtik-core && cargo clippy -p mtik-core -- -D warnings

   # Verified TypeScript-to-Rust parity gate (rust/safety-rs)
   rust-anything gate rust/safety-rs

   # Desktop GUI frontend build and Tauri Rust clippy
   npm --prefix apps/desktop install --ignore-scripts
   npm --prefix apps/desktop run build
   cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings
   ```

4. **Run isolated checks on macOS (optional sandbox harness):**
   ```bash
   python3 -I scripts/verify-isolated.py typecheck
   python3 -I scripts/verify-isolated.py build
   python3 -I scripts/verify-isolated.py test
   python3 -I scripts/verify-isolated.py tui-smoke
   ```
   The runner creates a disposable HOME/build directory, restricts writes, and permits only loopback networking. It caps CPU time, child processes, file size, wall time, and Node heap. Native-memory and total disk quotas are not enforced; use a resource-limited VM/container when those limits are required.

   On other platforms, run `npm run typecheck`, `npm run build`, and `npm test` inside a disposable container with dummy environment variables and no router access. The pseudo-terminal runner currently requires macOS.

4. **Check dependencies when changing the lockfile:**
   ```bash
   npm audit --audit-level=moderate
   ```
   Advisory checks require registry access and report the advisory state at the time they run. Do not force incompatible dependency majors to silence an advisory.

## Development Standards
- **Language:** All code, comments, UI text, error messages, and Markdown documentation must be written strictly in English.
- **Strict Layering:** Keep TypeScript concerns separated (`src/client/`, `src/config/`, `src/safety/`, `src/tui/`, `src/cli/`, `src/mcp/`), keep pure Rust domain logic in `crates/mtik-core/src/`, and keep Desktop IPC thin in `apps/desktop/src-tauri/src/main.rs`. Keep modules focused and under 800 lines per file.
- **Anti-Slop Comments:** Do not write decorative banners, obvious restatements, or workflow step commentary. Refer to `AGENTS.md`.
- **Zero Secrets:** Ensure tests and logs never expose plaintext passwords or tokens.
- **Vendor-Agnostic:** Always use generic identifiers (`ISP1`, `ISP2`, `WAN1`, `WAN2`).

## Submitting Pull Requests
1. Create a feature branch: `git checkout -b feature/my-feature`.
2. Run the applicable isolated checks above. Include verification evidence and identify any checks blocked by unavailable hardware or services.
3. Keep pull requests focused on a single concern.
4. Update `CHANGELOG.md` under `[Unreleased]` with a summary of your changes.

## Interface and safety changes

- Public HTTP/SSE must remain independent of router clients and credential/inventory storage. Test it with dummy credentials present to enforce that boundary.
- Local writes require audit context, a sanitized preview, interactive approval, state/target revalidation, and a verified 30-second watchdog. Dry-run must not create a scheduler or mutate router state.
- TUI form failures must leave input editable. Test keyboard focus, cancellation, resizing, and terminal restoration with a fake screen and the pseudo-terminal runner.
- Provisioning exports may contain required secrets; use private directories/files and never include their raw content in ordinary diagnostic output. New-directory TUI exports must refuse existing paths.
- Changes to router behavior require separate hardware validation. Mock tests do not prove device compatibility or successful recovery on a physical router.
