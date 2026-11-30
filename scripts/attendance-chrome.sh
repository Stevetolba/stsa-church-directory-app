#!/usr/bin/env bash
# Starts the dedicated, always-open Chrome that the weekly attendance sync
# attaches to (ADR-0021, "Live-browser automation"). Safe to run repeatedly:
# it does nothing if that Chrome is already listening.
#
# It has its own profile because Chrome refuses remote debugging on the default
# one. Sign in to Subsplash in this window once and leave it open.
#
# Security: while it runs, any program on this computer can drive this window
# (and its Subsplash sign-in) through the debugging port. The port is bound to
# 127.0.0.1 only. Don't use this window for anything but the sync.

set -euo pipefail

PORT="${ATTENDANCE_CHROME_PORT:-9222}"
PROFILE_DIR="${HOME}/Library/Application Support/stsa-attendance-chrome"
DASHBOARD_URL="https://dashboard.subsplash.com/"

if curl --silent --fail --max-time 3 "http://127.0.0.1:${PORT}/json/version" >/dev/null; then
  echo "Attendance Chrome is already running on port ${PORT}."
  exit 0
fi

mkdir -p "${PROFILE_DIR}"
chmod 700 "${PROFILE_DIR}"

# The three --disable-* flags keep a minimized or covered window responsive.
open -na "Google Chrome" --args \
  --user-data-dir="${PROFILE_DIR}" \
  --remote-debugging-port="${PORT}" \
  --remote-debugging-address=127.0.0.1 \
  --no-first-run \
  --no-default-browser-check \
  --disable-background-timer-throttling \
  --disable-backgrounding-occluded-windows \
  --disable-renderer-backgrounding \
  "${DASHBOARD_URL}"

for _ in $(seq 1 30); do
  if curl --silent --fail --max-time 1 "http://127.0.0.1:${PORT}/json/version" >/dev/null; then
    echo "Attendance Chrome started. Sign in to Subsplash in that window and leave it open."
    exit 0
  fi
  /bin/sleep 1
done

echo "Chrome started but port ${PORT} never answered." >&2
exit 1
