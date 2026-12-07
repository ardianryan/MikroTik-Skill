#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${MIKROTIK_SKILL_REPO:-https://github.com/ardianryan/MikroTik-Skill.git}"
INSTALL_DIR="${MIKROTIK_SKILL_HOME:-$HOME/.local/share/mikrotik-skill}"

echo "MikroTik NetDevOps Suite — Git Installer (Zero npm tokens / npx)"

if ! command -v git >/dev/null 2>&1; then
  echo "Error: git is required." >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= 20 is required." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js >= 20 is required (found $(node -v))." >&2
  exit 1
fi

if [ -f "./package.json" ] && grep -q '"name": "mikrotik-skill"' "./package.json"; then
  TARGET_DIR="$(pwd)"
  echo "Installing from local Git workspace: $TARGET_DIR"
  if [ -d "$TARGET_DIR/.git" ] && [ "${1:-}" = "--update" ]; then
    git -C "$TARGET_DIR" pull --ff-only
  fi
else
  TARGET_DIR="$INSTALL_DIR"
  if [ -d "$TARGET_DIR/.git" ]; then
    echo "Updating existing Git clone at $TARGET_DIR..."
    git -C "$TARGET_DIR" pull --ff-only
  else
    echo "Cloning $REPO_URL -> $TARGET_DIR..."
    mkdir -p "$(dirname "$TARGET_DIR")"
    git clone --depth 1 "$REPO_URL" "$TARGET_DIR"
  fi
fi

cd "$TARGET_DIR"
echo "Installing dependencies and building TypeScript..."
npm ci --ignore-scripts
npm run build
npm link

echo "Registering MCP server and syncing skills for local IDEs..."
node dist/cli/index.js install-mcp --target all --global || true

echo ""
echo "Installed successfully from Git!"
echo "  Launch interactive TUI : mtik"
echo "  Run NOC failure audit  : mtik doctor"
echo "  Update anytime via Git : mtik update"
