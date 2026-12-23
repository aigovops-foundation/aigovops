#!/usr/bin/env node
// Dead-man's-switch heartbeat ping (Healthchecks.io or compatible URL) for estate-sweep.yml.
//
// Sends a GET ping ONLY after the sweep has read at least one reachable, non-archived repository.
// If no ping URL is configured, or if zero repositories were checked, skips silently and exits 0.
// Never logs the ping URL (the path contains a capability token).
//
// Usage:
//   HEALTHCHECKS_PING_URL=... node scripts/healthcheck-ping.mjs --report sweep.json

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DEFAULT_TIMEOUT_MS = 10_000;
const USER_AGENT = "aigovops-checker-heartbeat/1.0";

export function countSweepWork(report) {
  const repos = Array.isArray(report?.repos) ? report.repos : [];
  const checked = repos.filter((r) => r && r.access === true && !r.archived).length;
  return checked > 0
    ? { ok: true, checked, reason: `${checked} repository(ies) checked` }
    : { ok: false, checked: 0, reason: "zero repositories checked" };
}

export async function sendHeartbeat({
  url,
  work,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  userAgent = USER_AGENT,
} = {}) {
  const target = typeof url === "string" ? url.trim() : "";
  if (!target) {
    return { sent: false, skipped: true, reason: "no ping URL configured" };
  }
  if (!work?.ok) {
    return { sent: false, skipped: true, reason: work?.reason || "no real work recorded" };
  }
  if (!/^https?:\/\//.test(target)) {
    return { sent: false, skipped: true, reason: "ping URL must start with http:// or https://" };
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(target, {
      method: "GET",
      signal: ctl.signal,
      headers: { "User-Agent": userAgent },
    });
    if (res?.body && typeof res.body.cancel === "function") {
      await Promise.race([
        res.body.cancel().catch(() => {}),
        new Promise((resolve) => ctl.signal.addEventListener("abort", resolve, { once: true })),
      ]);
    }
    return { sent: true, skipped: false, status: res.status, reason: work.reason };
  } catch (err) {
    return {
      sent: false,
      skipped: false,
      error: err?.name === "AbortError" ? `timeout after ${timeoutMs}ms` : (err?.name || "Error"),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function readReport(path) {
  if (!path) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i === -1 ? undefined : argv[i + 1];
}

async function main(argv) {
  const reportPath = arg(argv, "--report");
  const report = readReport(reportPath);
  const work = countSweepWork(report);
  const res = await sendHeartbeat({ url: process.env.HEALTHCHECKS_PING_URL, work });
  if (res.sent) {
    console.log(`healthcheck (sweep): ping sent (HTTP ${res.status}; ${res.reason})`);
  } else if (res.skipped) {
    console.log(`healthcheck (sweep): skipped (${res.reason})`);
  } else {
    console.log(`healthcheck (sweep): ping failed (${res.error}) — outside monitor will alert if pings stop`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
