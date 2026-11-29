/**
 * launchd/install.sh survives the bootout → bootstrap race.
 * Ported from loki's tests/ops/launchd-install-retry.test.ts (loki 60ba863).
 *
 * `launchctl bootout` returns before the old instance has finished going away.
 * Bootstrapping straight after it can therefore fail with 5 (Input/output
 * error) or 37 (Operation already in progress). On 2026-11-28, under load,
 * that aborted loki's and hermes's install scripts under `set -e` and left
 * their jobs UNLOADED. This script had the same shape.
 *
 * The contract:
 *   - 5 and 37 are retried, with a growing pause;
 *   - any other failure is reported at once, not retried;
 *   - success means `launchctl print` can see the job, not just that bootstrap returned 0;
 *   - the same applies to the "unchanged but not loaded" path;
 *   - a failure exits nonzero and names the job.
 *
 * launchctl is stubbed on PATH and HOME is a temp dir, so this never touches
 * the real launchd domain.
 */

import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync, readFileSync, existsSync, copyFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";

const LAUNCHD = import.meta.dir;
const INSTALL = join(LAUNCHD, "install.sh");
const LABEL = "com.busybar.server";

const STUB = `#!/usr/bin/env bash
state="$STUB_STATE"
echo "$*" >> "$state/calls.log"
case "$1" in
  bootout)
    rm -f "$state/loaded.$(basename "$2")"
    exit 0 ;;
  bootstrap)
    label="$(basename "$3" .plist)"
    if [ "$label" = "\${STUB_FAIL_LABEL:-}" ]; then
      n="$(cat "$state/fails.$label" 2>/dev/null || echo 0)"
      if [ "$n" -lt "\${STUB_FAIL_TIMES:-0}" ]; then
        echo $((n + 1)) > "$state/fails.$label"
        echo "Bootstrap failed: \${STUB_FAIL_CODE}: stub" >&2
        exit "\${STUB_FAIL_CODE}"
      fi
    fi
    touch "$state/loaded.$label"
    exit 0 ;;
  print)
    label="$(basename "$2")"
    [ "$label" = "\${STUB_PRINT_FAIL_LABEL:-}" ] && exit 113
    [ -e "$state/loaded.$label" ] && exit 0
    exit 113 ;;
esac
exit 0
`;

let root: string;
let stubBin: string;
let state: string;
let home: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "busybar-install-"));
  stubBin = join(root, "bin");
  state = join(root, "state");
  home = join(root, "home");
  for (const d of [stubBin, state, home]) mkdirSync(d, { recursive: true });
  writeFileSync(join(stubBin, "launchctl"), STUB);
  chmodSync(join(stubBin, "launchctl"), 0o755);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

/** Put an identical live copy in place, so install.sh takes the "unchanged" path. */
function preinstall({ loaded }: { loaded: boolean }) {
  const agents = join(home, "Library/LaunchAgents");
  mkdirSync(agents, { recursive: true });
  copyFileSync(join(LAUNCHD, `${LABEL}.plist`), join(agents, `${LABEL}.plist`));
  if (loaded) writeFileSync(join(state, `loaded.${LABEL}`), "");
}

function install(env: Record<string, string> = {}) {
  const proc = Bun.spawnSync([INSTALL], {
    env: {
      PATH: `${stubBin}:/usr/bin:/bin:/usr/sbin:/sbin`,
      HOME: home,
      STUB_STATE: state,
      BUSYBAR_LAUNCHCTL_RETRY_SLEEP: "0",
      ...env,
    },
  });
  const calls = existsSync(join(state, "calls.log")) ? readFileSync(join(state, "calls.log"), "utf-8") : "";
  return {
    exitCode: proc.exitCode,
    out: proc.stdout.toString(),
    err: proc.stderr.toString(),
    bootstraps: calls.split("\n").filter((l) => l.startsWith("bootstrap ") && l.endsWith(`/${LABEL}.plist`)).length,
    loaded: existsSync(join(state, `loaded.${LABEL}`)),
  };
}

describe("launchd/install.sh bootstrap retry", () => {
  test("a clean install loads the job once", () => {
    const r = install();
    expect(r.exitCode, r.err).toBe(0);
    expect(r.bootstraps).toBe(1);
    expect(r.loaded).toBe(true);
  });

  test("error 5 twice, then success: retried and loaded", () => {
    const r = install({ STUB_FAIL_LABEL: LABEL, STUB_FAIL_TIMES: "2", STUB_FAIL_CODE: "5" });
    expect(r.exitCode, r.err).toBe(0);
    expect(r.bootstraps).toBe(3);
    expect(r.loaded).toBe(true);
    expect(r.out).toContain(`reload → ${LABEL}`);
  });

  test("error 37 once, then success: retried and loaded", () => {
    const r = install({ STUB_FAIL_LABEL: LABEL, STUB_FAIL_TIMES: "1", STUB_FAIL_CODE: "37" });
    expect(r.exitCode, r.err).toBe(0);
    expect(r.bootstraps).toBe(2);
    expect(r.loaded).toBe(true);
  });

  test("error 5 forever: gives up, names the job, exits nonzero", () => {
    const r = install({ STUB_FAIL_LABEL: LABEL, STUB_FAIL_TIMES: "99", STUB_FAIL_CODE: "5" });
    expect(r.exitCode).not.toBe(0);
    expect(r.err).toContain(LABEL);
    expect(r.bootstraps).toBeGreaterThan(1);
    expect(r.bootstraps).toBeLessThan(99);
  });

  test("any other bootstrap error is not retried", () => {
    const r = install({ STUB_FAIL_LABEL: LABEL, STUB_FAIL_TIMES: "99", STUB_FAIL_CODE: "1" });
    expect(r.exitCode).not.toBe(0);
    expect(r.bootstraps).toBe(1);
    expect(r.err).toContain(LABEL);
  });

  test("bootstrap returned 0 but launchctl print can't see the job: that is a failure", () => {
    const r = install({ STUB_PRINT_FAIL_LABEL: LABEL });
    expect(r.exitCode).not.toBe(0);
    expect(r.err).toContain(LABEL);
  });

  test("unchanged and loaded: no bootstrap at all", () => {
    preinstall({ loaded: true });
    const r = install();
    expect(r.exitCode, r.err).toBe(0);
    expect(r.bootstraps).toBe(0);
    expect(r.out).toContain(`ok     → ${LABEL}`);
  });

  test("unchanged but not loaded: the load path retries error 5 too", () => {
    preinstall({ loaded: false });
    const r = install({ STUB_FAIL_LABEL: LABEL, STUB_FAIL_TIMES: "2", STUB_FAIL_CODE: "5" });
    expect(r.exitCode, r.err).toBe(0);
    expect(r.bootstraps).toBe(3);
    expect(r.loaded).toBe(true);
    expect(r.out).toContain(`load   → ${LABEL}`);
  });
});
