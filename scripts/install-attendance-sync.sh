#!/usr/bin/env bash
# Installs (or removes) the two LaunchAgents behind the weekly attendance sync
# (ADR-0021, "Live-browser automation"). Safe to run again, and needed again if
# this repo moves or Node is upgraded.
#
#   ./scripts/install-attendance-sync.sh
#   ./scripts/install-attendance-sync.sh --uninstall

set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_DIR="${HOME}/Library/LaunchAgents"
DATA_DIR="${HOME}/Library/Application Support/stsa-attendance-sync"
ENV_FILE="${DATA_DIR}/env"
DOMAIN="gui/$(id -u)"
LABELS=(org.stsa.attendance-chrome org.stsa.attendance-sync)

unload() {
  launchctl bootout "${DOMAIN}/$1" 2>/dev/null || return 0
  # bootout returns before the job is gone; bootstrapping too soon fails.
  for _ in $(seq 1 20); do
    launchctl print "${DOMAIN}/$1" >/dev/null 2>&1 || return 0
    /bin/sleep 0.5
  done
}

if [ "${1:-}" = "--uninstall" ]; then
  for label in "${LABELS[@]}"; do
    unload "${label}"
    rm -f "${AGENTS_DIR}/${label}.plist"
    echo "Removed ${label}"
  done
  echo "Left in place: ${DATA_DIR} (settings and exports) and the attendance Chrome profile."
  exit 0
elif [ "$#" -ne 0 ]; then
  echo "Usage: $0 [--uninstall]" >&2
  exit 1
fi

# The default `node` on this machine may be far too old, so pin nvm's v24.
NODE="$(ls -d "${HOME}"/.nvm/versions/node/v24*/bin/node 2>/dev/null | sort -V | tail -1 || true)"
if [ -z "${NODE}" ]; then
  echo "Node 24 not found under ~/.nvm. Run: nvm install 24" >&2
  exit 1
fi
if [ ! -f "${REPO}/node_modules/tsx/dist/cli.mjs" ] || [ ! -d "${REPO}/node_modules/playwright-core" ]; then
  echo "Dependencies missing. Run npm install in ${REPO} first." >&2
  exit 1
fi

mkdir -p "${AGENTS_DIR}" "${DATA_DIR}" "${HOME}/Library/Logs"
chmod 700 "${DATA_DIR}"
if [ ! -f "${ENV_FILE}" ]; then
  (umask 077 && printf '%s\n' '# APP_BASE_URL=https://directory.example.org' '# ATTENDANCE_IMPORT_TOKEN=' >"${ENV_FILE}")
fi
chmod 600 "${ENV_FILE}"

for label in "${LABELS[@]}"; do
  target="${AGENTS_DIR}/${label}.plist"
  sed -e "s|__REPO__|${REPO}|g" -e "s|__NODE__|${NODE}|g" -e "s|__HOME__|${HOME}|g" \
    "${REPO}/scripts/launchd/${label}.plist" >"${target}"
  plutil -lint -s "${target}"
  unload "${label}"
  launchctl bootstrap "${DOMAIN}" "${target}"
  echo "Installed ${label}"
done

echo
echo "The sync runs Mondays at 12:00, from whatever is checked out in ${REPO}."
if ! grep -q '^APP_BASE_URL=.' "${ENV_FILE}" || ! grep -q '^ATTENDANCE_IMPORT_TOKEN=.' "${ENV_FILE}"; then
  echo "STILL NEEDED: set APP_BASE_URL and ATTENDANCE_IMPORT_TOKEN in:"
  echo "  ${ENV_FILE}"
fi
echo "Then sign in to Subsplash in the attendance Chrome window and leave it open."
