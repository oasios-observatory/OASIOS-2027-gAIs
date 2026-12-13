#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# OASIOS Observatory — Linux Uninstaller
# MIT License — Copyright (c) 2026 Mikhail Bukhtoyarov
# ==============================================================================

INSTALL_DIR="${HOME}/.local/share/oasios-observatory"
BIN_DIR="${HOME}/.local/bin"
PURGE_DATA=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dir|--prefix)
      INSTALL_DIR="${2:?Missing directory}"
      shift 2
      ;;
    --bin-dir)
      BIN_DIR="${2:?Missing bin directory}"
      shift 2
      ;;
    --purge)
      PURGE_DATA=true
      shift
      ;;
    -h|--help)
      echo "Usage: bash scripts/uninstall-linux.sh [--dir <path>] [--bin-dir <path>] [--purge]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

LAUNCHER="${BIN_DIR}/oasios"
if [[ -x "${LAUNCHER}" ]]; then
  "${LAUNCHER}" stop >/dev/null 2>&1 || true
fi

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user disable --now oasios.service >/dev/null 2>&1 || true
fi

rm -f "${LAUNCHER}"
rm -f "${HOME}/.local/share/applications/oasios-observatory.desktop"
rm -f "${HOME}/.config/systemd/user/oasios.service"
rm -rf "${HOME}/.local/state/oasios-observatory"

if [[ "${PURGE_DATA}" == true && -d "${INSTALL_DIR}" ]]; then
  rm -rf "${INSTALL_DIR}"
  echo "Removed OASIOS Observatory and all installed files at ${INSTALL_DIR}."
elif [[ -d "${INSTALL_DIR}" ]]; then
  echo "Removed launcher and desktop/systemd entries."
  echo "Preserved install & data directory: ${INSTALL_DIR} (pass --purge to delete it too)."
else
  echo "OASIOS Observatory uninstalled."
fi
