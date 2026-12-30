#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# OASIOS Observatory — Linux Installer
# MIT License — Copyright (c) 2026 Mikhail Bukhtoyarov
# ==============================================================================

APP_NAME="OASIOS Observatory"
DEFAULT_INSTALL_DIR="${HOME}/.local/share/oasios-observatory"
DEFAULT_BIN_DIR="${HOME}/.local/bin"
DEFAULT_PORT="3000"
DEFAULT_MODEL="Gemma3:4b"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

INSTALL_DIR="${DEFAULT_INSTALL_DIR}"
BIN_DIR="${DEFAULT_BIN_DIR}"
PORT="${DEFAULT_PORT}"
OLLAMA_MODEL="${DEFAULT_MODEL}"
IN_PLACE=false
WITH_OLLAMA=false
INSTALL_NODE=false
ENABLE_SYSTEMD=false
SKIP_BUILD=false
AUTO_YES=false

usage() {
  cat <<'EOF'
OASIOS Observatory — Linux Installer

Usage:
  bash scripts/install-linux.sh [OPTIONS]

Options:
  --in-place          Install dependencies and build inside the current repository
                      instead of copying to ~/.local/share/oasios-observatory
  --dir <path>        Target installation directory (default: ~/.local/share/oasios-observatory)
  --bin-dir <path>    Launcher binary directory (default: ~/.local/bin)
  --port <port>       HTTP port for Express + Vite server (default: 3000)
  --with-ollama       Install Ollama (if missing) and pull the configured LLM
  --model <name>      Ollama model to pull with --with-ollama (default: Gemma3:4b)
  --install-node      Install Node.js 24 LTS via nvm if Node >= 24.12 is not present
  --systemd           Create and start a systemd --user service (oasios.service)
  --no-build          Skip production Vite build (npm run build)
  -y, --yes           Non-interactive mode (accept defaults)
  -h, --help          Show this help message

Examples:
  bash scripts/install-linux.sh
  bash scripts/install-linux.sh --with-ollama --model Gemma3:4b --systemd
  bash scripts/install-linux.sh --in-place --port 3000
EOF
}

log_info()  { printf "\033[1;34m[OASIOS]\033[0m %s\n" "$*"; }
log_ok()    { printf "\033[1;32m[OK]\033[0m %s\n" "$*"; }
log_warn()  { printf "\033[1;33m[WARN]\033[0m %s\n" "$*"; }
log_err()   { printf "\033[1;31m[ERROR]\033[0m %s\n" "$*" >&2; }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --in-place)
      IN_PLACE=true
      shift
      ;;
    --dir|--prefix)
      INSTALL_DIR="${2:?Missing path for $1}"
      shift 2
      ;;
    --bin-dir)
      BIN_DIR="${2:?Missing path for --bin-dir}"
      shift 2
      ;;
    --port)
      PORT="${2:?Missing port number}"
      shift 2
      ;;
    --with-ollama)
      WITH_OLLAMA=true
      shift
      ;;
    --model)
      OLLAMA_MODEL="${2:?Missing model name}"
      shift 2
      ;;
    --install-node)
      INSTALL_NODE=true
      shift
      ;;
    --systemd)
      ENABLE_SYSTEMD=true
      shift
      ;;
    --no-build)
      SKIP_BUILD=true
      shift
      ;;
    -y|--yes)
      AUTO_YES=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log_err "Unknown option: $1"
      usage
      exit 1
      ;;
  esac
done

if [[ "$(uname -s)" != "Linux" ]]; then
  log_err "This installer targets Linux. Detected OS: $(uname -s)."
  log_err "On macOS or Windows, install Node.js >= 24.12 and run: npm install && npm run build && NODE_ENV=production npm start"
  exit 1
fi

if [[ ! -f "${REPO_ROOT}/package.json" || ! -f "${REPO_ROOT}/server.ts" ]]; then
  log_err "Run this script from inside the OASIOS repository (missing package.json or server.ts in ${REPO_ROOT})."
  exit 1
fi

if ! [[ "${PORT}" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  log_err "Invalid port: ${PORT}"
  exit 1
fi

if [[ "${IN_PLACE}" == true ]]; then
  INSTALL_DIR="${REPO_ROOT}"
fi

install_node_via_nvm() {
  if ! command -v curl >/dev/null 2>&1; then
    log_err "curl is required to install Node.js via nvm. Install curl first (e.g. sudo apt install curl)."
    exit 1
  fi
  export NVM_DIR="${HOME}/.nvm"
  if [[ ! -s "${NVM_DIR}/nvm.sh" ]]; then
    log_info "Installing nvm into ${NVM_DIR}..."
    curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
  fi
  # shellcheck disable=SC1091
  source "${NVM_DIR}/nvm.sh"
  log_info "Installing Node.js 24 LTS via nvm..."
  nvm install 24
  nvm use 24
}

check_node() {
  if [[ -s "${HOME}/.nvm/nvm.sh" ]] && ! command -v node >/dev/null 2>&1; then
    # shellcheck disable=SC1091
    source "${HOME}/.nvm/nvm.sh" || true
  fi

  local need_node=false
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    need_node=true
  else
    local node_ver node_major
    node_ver="$(node -v | sed 's/^v//')"
    node_major="${node_ver%%.*}"
    if (( node_major < 24 || (node_major == 24 && $(echo "$node_ver" | cut -d. -f2) < 12) )); then
      log_warn "Found Node.js v${node_ver}, but OASIOS requires Node.js >= 24.12 (v24+ recommended)."
      need_node=true
    fi
  fi

  if [[ "${need_node}" == true ]]; then
    if [[ "${INSTALL_NODE}" == true ]]; then
      install_node_via_nvm
    else
      log_err "Node.js >= 24.12 and npm are required."
      echo ""
      echo "Install Node.js 24 LTS using one of:"
      echo "  • nvm (no sudo):   bash scripts/install-linux.sh --install-node"
      echo "  • Debian/Ubuntu:   curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt-get install -y nodejs"
      echo "  • Fedora/RHEL:     sudo dnf install -y nodejs npm"
      echo "  • Arch Linux:      sudo pacman -S nodejs npm"
      exit 1
    fi
  fi
}

log_info "Checking prerequisites..."
check_node

NODE_BIN="$(command -v node)"
NPM_BIN="$(command -v npm)"
NODE_VER_RAW="$(node -v | sed 's/^v//')"
log_ok "Node.js v${NODE_VER_RAW} (${NODE_BIN}) & npm $(npm -v)"

# Always use local tsx CLI so Node 24 LTS and all Node 24+ versions execute server.ts reliably
USE_NATIVE_TS=false

if [[ "${IN_PLACE}" == false ]]; then
  log_info "Installing OASIOS files to ${INSTALL_DIR}..."
  mkdir -p "${INSTALL_DIR}"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude 'node_modules' \
      --exclude 'dist' \
      --exclude '.git' \
      --exclude '.aistudio' \
      --exclude 'oasios-observatory-report-*.pdf' \
      "${REPO_ROOT}/" "${INSTALL_DIR}/"
  else
    # Portable fallback using tar without overwriting an existing .env or data store
    mkdir -p "${INSTALL_DIR}"
    tar -C "${REPO_ROOT}" \
      --exclude='./node_modules' \
      --exclude='./dist' \
      --exclude='./.git' \
      --exclude='./.aistudio' \
      --exclude='./oasios-observatory-report-*.pdf' \
      -cf - . | tar -C "${INSTALL_DIR}" -xf -
  fi
  log_ok "Files synced to ${INSTALL_DIR}"
else
  log_info "Installing in-place inside ${INSTALL_DIR}"
fi

cd "${INSTALL_DIR}"

# Configure .env if missing
if [[ ! -f ".env" ]]; then
  if [[ -f ".env.example" ]]; then
    cp ".env.example" ".env"
  else
    touch ".env"
  fi
  if grep -q '^PORT=' ".env" 2>/dev/null; then
    sed -i "s/^PORT=.*/PORT=${PORT}/" ".env"
  else
    echo "PORT=${PORT}" >> ".env"
  fi
  if ! grep -q '^OLLAMA_HOST=' ".env" 2>/dev/null; then
    echo "OLLAMA_HOST=http://localhost:11434" >> ".env"
  fi
  log_ok "Created ${INSTALL_DIR}/.env (PORT=${PORT})"
else
  log_info "Preserving existing ${INSTALL_DIR}/.env"
fi

mkdir -p "${INSTALL_DIR}/data/processed" "${INSTALL_DIR}/reports"

log_info "Installing npm dependencies..."
if [[ -f "${INSTALL_DIR}/package-lock.json" ]]; then
  if ! "${NPM_BIN}" ci --no-audit --no-fund; then
    "${NPM_BIN}" install --no-audit --no-fund
  fi
else
  "${NPM_BIN}" install --no-audit --no-fund
fi
log_ok "Dependencies installed"

if [[ "${SKIP_BUILD}" == false ]]; then
  log_info "Building frontend bundle (vite build)..."
  "${NPM_BIN}" run build
  log_ok "Production build complete"
fi

if [[ "${WITH_OLLAMA}" == true ]]; then
  if ! command -v ollama >/dev/null 2>&1; then
    log_info "Installing Ollama for local LLM inference..."
    if ! command -v curl >/dev/null 2>&1; then
      log_err "curl is required to install Ollama."
      exit 1
    fi
    curl -fsSL https://ollama.com/install.sh | sh
  else
    log_ok "Ollama already installed: $(ollama --version 2>/dev/null || echo 'present')"
  fi

  # Ensure Ollama daemon is listening before pulling
  if ! curl -fsS "http://localhost:11434/api/tags" >/dev/null 2>&1; then
    log_info "Starting temporary Ollama server to pull ${OLLAMA_MODEL}..."
    nohup ollama serve >/tmp/oasios-ollama.log 2>&1 &
    for _ in $(seq 1 15); do
      if curl -fsS "http://localhost:11434/api/tags" >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
  fi

  log_info "Pulling Ollama model '${OLLAMA_MODEL}' (this may take a few minutes)..."
  ollama pull "${OLLAMA_MODEL}"
  log_ok "Ollama model '${OLLAMA_MODEL}' ready"
fi

# Verify Express 5 production boot via local doctor
if [[ "${SKIP_BUILD}" == false ]] && [[ -f "${INSTALL_DIR}/scripts/install.mjs" ]]; then
  log_info "Running live server startup verification..."
  if ! "${NODE_BIN}" "${INSTALL_DIR}/scripts/install.mjs" --check >/dev/null 2>&1; then
    log_warn "Startup check reported warnings; run 'oasios doctor' for full diagnostics."
  else
    log_ok "Verified production server startup & /api/health"
  fi
fi

# Create CLI launcher (~/.local/bin/oasios)
mkdir -p "${BIN_DIR}"
STATE_DIR="${HOME}/.local/state/oasios-observatory"
mkdir -p "${STATE_DIR}"

LAUNCHER_PATH="${BIN_DIR}/oasios"
cat > "${LAUNCHER_PATH}" <<EOF
#!/usr/bin/env bash
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR}"
STATE_DIR="${STATE_DIR}"
PID_FILE="\${STATE_DIR}/oasios.pid"
LOG_FILE="\${STATE_DIR}/oasios.log"
NODE_BIN="${NODE_BIN}"
TSX_CLI="\${INSTALL_DIR}/node_modules/tsx/dist/cli.mjs"

mkdir -p "\${STATE_DIR}"

load_env() {
  if [[ -f "\${INSTALL_DIR}/.env" ]]; then
    set -a
    # shellcheck disable=SC1091
    source "\${INSTALL_DIR}/.env"
    set +a
  fi
  export PORT="\${PORT:-${PORT}}"
}

run_server_cmd() {
  cd "\${INSTALL_DIR}"
  if [[ -f "\${TSX_CLI}" ]]; then
    exec "\${NODE_BIN}" "\${TSX_CLI}" server.ts
  else
    exec "\${INSTALL_DIR}/node_modules/.bin/tsx" server.ts
  fi
}

is_running() {
  if [[ -f "\${PID_FILE}" ]]; then
    local pid
    pid="\$(cat "\${PID_FILE}" 2>/dev/null || true)"
    if [[ -n "\${pid}" ]] && kill -0 "\${pid}" 2>/dev/null; then
      return 0
    fi
  fi
  return 1
}

cmd="\${1:-start}"
case "\${cmd}" in
  start)
    load_env
    if is_running; then
      echo "OASIOS Observatory is already running (PID \$(cat "\${PID_FILE}")) on http://localhost:\${PORT}"
      exit 0
    fi
    if [[ ! -f "\${INSTALL_DIR}/dist/index.html" ]]; then
      echo "No dist/index.html found; building frontend..."
      (cd "\${INSTALL_DIR}" && npm run build)
    fi
    export NODE_ENV=production
    cd "\${INSTALL_DIR}"
    nohup "\${NODE_BIN}" "\${TSX_CLI}" server.ts >> "\${LOG_FILE}" 2>&1 &
    echo \$! > "\${PID_FILE}"

    # Wait up to 8s for /api/health
    ready=false
    for _ in \$(seq 1 16); do
      if ! is_running; then
        break
      fi
      if command -v curl >/dev/null 2>&1 && curl -fsS "http://localhost:\${PORT}/api/health" >/dev/null 2>&1; then
        ready=true
        break
      fi
      sleep 0.5
    done

    if is_running; then
      if [[ "\${ready}" == "true" ]]; then
        echo "OASIOS Observatory started and verified on http://localhost:\${PORT} (PID \$(cat "\${PID_FILE}"))"
      else
        echo "OASIOS Observatory started on http://localhost:\${PORT} (PID \$(cat "\${PID_FILE}"))"
      fi
      echo "Logs: \${LOG_FILE}"
    else
      echo "Failed to start OASIOS Observatory. Last 25 log lines (\${LOG_FILE}):" >&2
      tail -n 25 "\${LOG_FILE}" >&2 || true
      echo "" >&2
      echo "Troubleshooting:" >&2
      echo "  - Run diagnostics: oasios doctor" >&2
      echo "  - Try alternate port: PORT=3001 oasios foreground" >&2
      exit 1
    fi
    ;;
  foreground|serve)
    load_env
    export NODE_ENV="\${NODE_ENV:-production}"
    run_server_cmd
    ;;
  dev)
    load_env
    export NODE_ENV=development
    run_server_cmd
    ;;
  stop)
    if is_running; then
      pid="\$(cat "\${PID_FILE}")"
      kill "\${pid}" 2>/dev/null || true
      for _ in \$(seq 1 10); do
        if ! kill -0 "\${pid}" 2>/dev/null; then
          break
        fi
        sleep 0.5
      done
      rm -f "\${PID_FILE}"
      echo "OASIOS Observatory stopped."
    else
      rm -f "\${PID_FILE}"
      echo "OASIOS Observatory is not running."
    fi
    ;;
  restart)
    "\$0" stop
    "\$0" start
    ;;
  status)
    load_env
    if is_running; then
      echo "Running (PID \$(cat "\${PID_FILE}")) -> http://localhost:\${PORT}"
    else
      echo "Stopped"
    fi
    if command -v curl >/dev/null 2>&1; then
      curl -fsS "http://localhost:\${PORT}/api/health" 2>/dev/null && echo "" || true
    fi
    ;;
  doctor)
    cd "\${INSTALL_DIR}"
    exec "\${NODE_BIN}" "\${INSTALL_DIR}/scripts/install.mjs" --check
    ;;
  logs)
    touch "\${LOG_FILE}"
    tail -n 60 -f "\${LOG_FILE}"
    ;;
  open)
    load_env
    url="http://localhost:\${PORT}"
    echo "\${url}"
    if command -v xdg-open >/dev/null 2>&1; then
      xdg-open "\${url}" >/dev/null 2>&1 &
    fi
    ;;
  uninstall)
    exec bash "\${INSTALL_DIR}/scripts/uninstall-linux.sh" "\${@:2}"
    ;;
  *)
    echo "Usage: oasios {start|stop|restart|status|doctor|logs|open|foreground|dev|uninstall}"
    exit 1
    ;;
esac
EOF
chmod +x "${LAUNCHER_PATH}"
log_ok "Installed CLI launcher: ${LAUNCHER_PATH}"

# Create XDG desktop shortcut
APPS_DIR="${HOME}/.local/share/applications"
mkdir -p "${APPS_DIR}"
DESKTOP_FILE="${APPS_DIR}/oasios-observatory.desktop"
cat > "${DESKTOP_FILE}" <<EOF
[Desktop Entry]
Type=Application
Name=OASIOS Observatory
Comment=Open Artificial Superintelligence Ontologies and Scenarios Observatory
Exec=sh -c '"${LAUNCHER_PATH}" start && "${LAUNCHER_PATH}" open'
Terminal=false
Categories=Science;Education;Development;
StartupNotify=true
EOF
log_ok "Created desktop launcher: ${DESKTOP_FILE}"

# Optional systemd --user unit
if [[ "${ENABLE_SYSTEMD}" == true ]]; then
  if command -v systemctl >/dev/null 2>&1; then
    SYSTEMD_DIR="${HOME}/.config/systemd/user"
    mkdir -p "${SYSTEMD_DIR}"
    SERVICE_FILE="${SYSTEMD_DIR}/oasios.service"
    cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=OASIOS Observatory Web & API Server
After=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
EnvironmentFile=-${INSTALL_DIR}/.env
Environment=NODE_ENV=production
ExecStart=${LAUNCHER_PATH} foreground
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
    if systemctl --user daemon-reload >/dev/null 2>&1 && systemctl --user enable --now oasios.service >/dev/null 2>&1; then
      log_ok "Enabled and started systemd user service: oasios.service"
    else
      log_warn "Wrote ${SERVICE_FILE}, but systemd --user daemon is not active in this shell."
      log_warn "Run manually when logged into a user session: systemctl --user enable --now oasios.service"
    fi
  else
    log_warn "systemctl not found; skipping systemd service setup."
  fi
fi

echo ""
log_ok "${APP_NAME} installation complete!"
echo "  Install dir : ${INSTALL_DIR}"
echo "  Launcher    : ${LAUNCHER_PATH}"
echo "  Data store  : ${INSTALL_DIR}/data/processed/oasios_store.sqlite"
echo "  URL         : http://localhost:${PORT}"
echo ""
if [[ ":${PATH}:" != *":${BIN_DIR}:"* ]]; then
  echo "Add ${BIN_DIR} to your PATH (add to ~/.bashrc or ~/.zshrc):"
  echo "  export PATH=\"${BIN_DIR}:\$PATH\""
  echo ""
fi
echo "Quick commands:"
echo "  oasios start     # Start background server on port ${PORT} & verify /api/health"
echo "  oasios open      # Open http://localhost:${PORT} in your browser"
echo "  oasios status    # Check process and /api/health"
echo "  oasios doctor    # Run environment & port diagnostics"
echo "  oasios logs      # Tail runtime logs"
echo "  oasios stop      # Stop background server"
echo ""
echo "In-repo cross-platform commands (macOS / Linux / Windows):"
echo "  npm run start:local   # Start server reliably across Node >= 24.12"
echo "  npm run doctor        # Diagnose setup & Express boot"
echo ""
if [[ "${WITH_OLLAMA}" == false ]]; then
  echo "Optional local LLM (runs offline deterministic templates by default without Ollama):"
  echo "  curl -fsSL https://ollama.com/install.sh | sh && ollama pull ${OLLAMA_MODEL}"
fi
