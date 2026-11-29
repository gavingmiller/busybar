#!/usr/bin/env bash
# Install this repo's launchd job into ~/Library/LaunchAgents.
# The repo copy is the source of truth: edit launchd/*.plist here, then run
# this script. Idempotent: copies only when the file differs and reloads
# only then (or when the job isn't loaded yet).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"
mkdir -p "$AGENTS" "$HOME/Library/Logs/busybar"

# bootstrap_job LABEL PLIST: load a job, surviving the bootout race.
# `launchctl bootout` returns before the old instance is gone, so a bootstrap
# straight after it can fail with 5 (Input/output error) or 37 (Operation
# already in progress). On 2026-11-28, under load, that made `set -e` abort
# the same pattern in loki and hermes and left their jobs UNLOADED. Those two
# codes are retried with a growing pause. Any other failure is reported at
# once. Success means `launchctl print` can see the job, not just that
# bootstrap returned 0. Mirrors loki's launchd/install.sh (60ba863);
# launchd/install.test.ts pins it.
RETRY_SLEEP="${BUSYBAR_LAUNCHCTL_RETRY_SLEEP:-1}"
RETRY_ATTEMPTS="${BUSYBAR_LAUNCHCTL_RETRY_ATTEMPTS:-6}"
bootstrap_job() {
  local label="$1" plist="$2" attempt=1 rc
  while :; do
    rc=0
    launchctl bootstrap "gui/$UID_N" "$plist" || rc=$?
    [ "$rc" -eq 0 ] && break
    if { [ "$rc" -ne 5 ] && [ "$rc" -ne 37 ]; } || [ "$attempt" -ge "$RETRY_ATTEMPTS" ]; then
      echo "error  → $label: launchctl bootstrap failed ($rc) after $attempt attempt(s); job is NOT loaded" >&2
      return 1
    fi
    sleep "$((RETRY_SLEEP * attempt))"
    attempt=$((attempt + 1))
  done
  if ! launchctl print "gui/$UID_N/$label" >/dev/null 2>&1; then
    echo "error  → $label: bootstrap returned 0 but launchctl print can't see the job" >&2
    return 1
  fi
}

failed=()
for src in "$HERE"/com.busybar.*.plist; do
  name="$(basename "$src")"
  label="${name%.plist}"
  dst="$AGENTS/$name"
  if ! cmp -s "$src" "$dst" 2>/dev/null; then
    cp -p "$src" "$dst"
    echo "plist  → $name"
    launchctl bootout "gui/$UID_N/$label" 2>/dev/null || true
    if bootstrap_job "$label" "$dst"; then
      echo "reload → $label"
    else
      failed+=("$label")
    fi
  elif ! launchctl print "gui/$UID_N/$label" >/dev/null 2>&1; then
    if bootstrap_job "$label" "$dst"; then
      echo "load   → $label"
    else
      failed+=("$label")
    fi
  else
    echo "ok     → $label (unchanged, loaded)"
  fi
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo "FAILED to load: ${failed[*]}" >&2
  exit 1
fi
