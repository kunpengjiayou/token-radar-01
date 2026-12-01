#!/usr/bin/env node
// scripts/check.mjs — local gate check for the token-radar entry.
// My own re-implementation of the competition's seven gate rows, from the
// requirements (dashboard_files, board_file, sorted_by_value, coverage,
// farm_steps, screenshots, dossier_matches).
//
//   node scripts/check.mjs <snapshot.json> <output-dir>
//
// The dossier row is verified for byte-identity: the vendored kit library
// (vendor/makefun-board.ts, the scorer's own file) rebuilds the dossier
// from the output directory with the gate's exact caps and the bytes must
// match dossier.json exactly (see DEVLOG.md).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { buildDossier } from "../vendor/makefun-board.ts";

const [snapshotPath, outDir] = process.argv.slice(2);
if (!snapshotPath || !outDir) {
  console.error("usage: node scripts/check.mjs <snapshot.json> <output-dir>");
  process.exit(2);
}

const results = [];
function report(name, status, detail) {
  results.push({ name, status });
  console.log(`${status.padEnd(5)} ${name}  ${detail}`);
}
function pass(name, detail) { report(name, "PASS", detail); }
function fail(name, detail) { report(name, "FAIL", detail); }
function skip(name, detail) { report(name, "SKIP", detail); }

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
const protocols = new Map(snapshot.protocols.map((p) => [p.slug, p]));
const watchlist = snapshot.watchlist;

// --- 1. dashboard_files ---
{
  const dashDir = join(outDir, "dashboard");
  const files = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else files.push(full);
    }
  };
  let ok = true;
  let detail = "";
  if (!existsSync(join(dashDir, "index.html"))) {
    ok = false;
    detail = "index.html missing";
  }
  walk(dashDir);
  const totalBytes = files.reduce((a, f) => a + statSync(f).size, 0);
  const hasCss = files.some((f) => extname(f) === ".css");
  const hasJs = files.some((f) => extname(f) === ".js");
  if (!hasCss || !hasJs) {
    ok = false;
    detail += " missing css/js;";
  }
  if (files.length > 400 || totalBytes > 4 * 1024 * 1024) {
    ok = false;
    detail += " over file/byte cap;";
  }
  const badName = files.find((f) => {
    const base = f.split("/").pop();
    return !/^[A-Za-z0-9._-]+$/.test(base) || base.length > 128 || base.startsWith(".") || base.startsWith("-");
  });
  if (badName) {
    ok = false;
    detail += ` bad filename ${badName};`;
  }
  const urlRe = /https?:\/\//;
  const withUrl = files.find((f) => urlRe.test(readFileSync(f, "utf8")));
  if (withUrl) {
    ok = false;
    detail += ` network reference in ${withUrl};`;
  }
  if (ok) pass("dashboard_files", `${files.length} files, ${totalBytes} bytes, no network refs`);
  else fail("dashboard_files", detail || "failed");
}

// --- 2/3/4/5. board ---
let rows = null;
{
  const boardPath = join(outDir, "board.json");
  if (!existsSync(boardPath)) {
    fail("board_file", "board.json missing");
  } else {
    const board = JSON.parse(readFileSync(boardPath, "utf8"));
    rows = Array.isArray(board) ? board : board.rows;
    const size = statSync(boardPath).size;
    let ok = true;
    const problems = [];
    if (!Array.isArray(rows) || rows.length < 100 || rows.length > 4000) {
      ok = false;
      problems.push(`rows=${Array.isArray(rows) ? rows.length : "?"}`);
    }
    if (size > 8 * 1024 * 1024) {
      ok = false;
      problems.push(`size=${size}`);
    }
    const seen = new Set();
    for (const r of rows ?? []) {
      if (typeof r.slug !== "string" || !protocols.has(r.slug)) {
        ok = false;
        problems.push(`bad slug ${String(r.slug)}`);
        break;
      }
      if (seen.has(r.slug)) {
        ok = false;
        problems.push(`duplicate slug ${r.slug}`);
        break;
      }
      seen.add(r.slug);
      if (typeof r.name !== "string" || r.name.length === 0) {
        ok = false;
        problems.push(`empty name ${r.slug}`);
        break;
      }
      if (!Number.isInteger(r.rank) || r.rank <= 0) {
        ok = false;
        problems.push(`bad rank ${r.slug}`);
        break;
      }
      if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
        ok = false;
        problems.push(`bad value ${r.slug}`);
        break;
      }
      if (!Array.isArray(r.farm_steps) || r.farm_steps.length < 3 || r.farm_steps.length > 12) {
        ok = false;
        problems.push(`farm_steps count ${r.slug}`);
        break;
      }
      const badStep = r.farm_steps.find(
        (s) => typeof s !== "string" || s.trim().length < 20 || s.trim().length > 600,
      );
      if (badStep !== undefined) {
        ok = false;
        problems.push(`farm_step length ${r.slug}`);
        break;
      }
    }
    if (ok) pass("board_file", `${rows.length} rows, ${size} bytes`);
    else fail("board_file", problems.join("; "));
  }
}

if (rows) {
  // sorted_by_value
  {
    const ranks = rows.map((r) => r.rank).sort((a, b) => a - b);
    const ranksOk = ranks.every((r, i) => r === i + 1);
    const byRank = [...rows].sort((a, b) => a.rank - b.rank);
    const sortedOk = byRank.every((r, i) => i === 0 || r.implied_value_usd <= byRank[i - 1].implied_value_usd);
    const values = new Set(byRank.map((r) => r.implied_value_usd));
    if (ranksOk && sortedOk && values.size > 1) {
      pass("sorted_by_value", `ranks 1..${rows.length}, values non-increasing, ${values.size} distinct values`);
    } else {
      fail("sorted_by_value", `ranksOk=${ranksOk} sortedOk=${sortedOk} distinct=${values.size}`);
    }
  }
  // coverage
  {
    const rowSlugs = new Set(rows.map((r) => r.slug));
    const missing = watchlist.filter((s) => !rowSlugs.has(s));
    if (missing.length === 0) pass("coverage", `${watchlist.length}/${watchlist.length} watchlist covered`);
    else fail("coverage", `missing: ${missing.join(", ")}`);
  }
  // farm_steps (standalone row)
  {
    const bad = rows.find(
      (r) =>
        !Array.isArray(r.farm_steps) ||
        r.farm_steps.length < 3 ||
        r.farm_steps.length > 12 ||
        r.farm_steps.some((s) => typeof s !== "string" || s.trim().length < 20 || s.trim().length > 600),
    );
    if (!bad) pass("farm_steps", "every row has 3–12 steps of 20–600 chars");
    else fail("farm_steps", `bad row ${bad.slug}`);
  }
}

// --- 6. screenshots ---
{
  const shotDir = join(outDir, "screenshots");
  const shots = existsSync(shotDir)
    ? readdirSync(shotDir).filter((f) => !f.startsWith("."))
    : [];
  const problems = [];
  if (shots.length < 3 || shots.length > 4) problems.push(`count=${shots.length}`);
  for (const f of shots) {
    const buf = readFileSync(join(shotDir, f));
    if (buf.length > 512 * 1024) problems.push(`${f} over 512 KiB`);
    const size = imageSize(buf);
    if (!size) {
      problems.push(`${f} not a whole PNG/JPEG`);
      continue;
    }
    const long = Math.max(size.width, size.height);
    const short = Math.min(size.width, size.height);
    if (long > 1440 || short < 800) {
      problems.push(`${f} is ${size.width}x${size.height}`);
    }
  }
  if (problems.length === 0) {
    pass("screenshots", shots.map((f) => {
      const buf = readFileSync(join(shotDir, f));
      const s = imageSize(buf);
      return `${f} ${s.width}x${s.height} ${Math.round(buf.length / 1024)}KB`;
    }).join("; "));
  } else {
    fail("screenshots", problems.join("; "));
  }
}

function imageSize(buf) {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) return null;
      const marker = buf[off + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      const len = buf.readUInt16BE(off + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
      }
      off += 2 + len;
    }
  }
  return null;
}

// --- 7. dossier (byte-identity with the vendored kit library) ---
{
  const dossierPath = join(outDir, "dossier.json");
  if (!existsSync(dossierPath)) {
    fail("dossier_matches", "dossier.json missing");
  } else if (statSync(dossierPath).size > 1.5 * 1024 * 1024) {
    fail("dossier_matches", "dossier.json over 1.5 MiB");
  } else {
    const written = readFileSync(dossierPath);
    let rebuilt = null;
    try {
      rebuilt = buildDossier(outDir, { text_max_bytes: 65536 });
    } catch (e) {
      fail("dossier_matches", `buildDossier threw: ${e.message}`);
    }
    if (rebuilt !== null) {
      if (Buffer.compare(written, rebuilt) === 0) {
        pass(
          "dossier_matches",
          `dossier.json byte-identical to buildDossier rebuild (${written.length} bytes)`,
        );
      } else {
        fail(
          "dossier_matches",
          `dossier.json differs from buildDossier rebuild (written ${written.length} bytes, rebuilt ${rebuilt.length} bytes)`,
        );
      }
    }
  }
}

const failed = results.filter((r) => r.status === "FAIL").length;
console.log(failed === 0 ? "check: all verifiable rows pass" : `check: ${failed} row(s) failed`);
process.exit(failed === 0 ? 0 : 1);
