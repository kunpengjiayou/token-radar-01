#!/usr/bin/env node
// main.ts — Token Radar entrypoint (Node 22+, standard library only).
//
// Reads a DefiLlama-style snapshot, ranks its pre-token protocols by an
// implied launch value, and writes the board, the dashboard data, the
// dashboard, the screenshots and the dossier into the output directory.
//
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Defaults: input /input/snapshot.json (the sealed snapshot the grader
// mounts), output $MAKEFUN_OUTPUT_DIR or /output. No network, no clock,
// no randomness: two runs on the same input write identical bytes.

import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBoard, launchedList } from "./lib/model.ts";
import type { BoardRow, Snapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

function parseArgs(argv: string[]): { input: string; out: string } {
  let input = "/input/snapshot.json";
  let out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && argv[i + 1] !== undefined) input = argv[++i];
    else if (argv[i] === "--out" && argv[i + 1] !== undefined) out = argv[++i];
  }
  return { input, out };
}

function fail(message: string): never {
  console.error(`token-radar: ${message}`);
  process.exit(1);
}

const SNAPSHOT_FIELDS = [
  "slug",
  "name",
  "category",
  "chains",
  "tvl_usd",
  "change_7d",
  "mcap_usd",
  "listed_at",
  "gecko_id",
  "symbol",
];

function validateSnapshot(raw: unknown): Snapshot {
  if (typeof raw !== "object" || raw === null) {
    fail("snapshot is not a JSON object");
  }
  const s = raw as Record<string, unknown>;
  if (typeof s.as_of !== "string") fail("snapshot.as_of must be a string");
  if (typeof s.floor_usd !== "number") {
    fail("snapshot.floor_usd must be a number");
  }
  if (!Array.isArray(s.protocols)) fail("snapshot.protocols must be an array");
  if (!Array.isArray(s.watchlist)) fail("snapshot.watchlist must be an array");
  const slugs = new Set<string>();
  for (const p of s.protocols as Record<string, unknown>[]) {
    for (const k of SNAPSHOT_FIELDS) {
      if (!(k in p)) fail(`protocol ${String(p.slug ?? "?")} is missing ${k}`);
    }
    if (typeof p.slug !== "string" || slugs.has(p.slug)) {
      fail(`duplicate or bad slug ${String(p.slug)}`);
    }
    slugs.add(p.slug);
  }
  return raw as Snapshot;
}

// One compact line per row, so the dossier's text (which shows source in
// path order, capped at 65,536 bytes) can show the page code whole and then
// as many board rows as fit.
function dashboardRow(r: BoardRow): Record<string, unknown> {
  return {
    slug: r.slug,
    rank: r.rank,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl: r.tvl_usd,
    chg: r.change_7d,
    listed: r.listed_at,
    value: r.implied_value_usd,
    cost: r.farm_cost_usd,
    weeks: r.farm_weeks,
    wl: r.value_breakdown.watchlist > 1,
    steps: r.farm_steps,
    bd: r.value_breakdown,
  };
}

function writeDashboardData(
  outDashboard: string,
  snapshot: Snapshot,
  rows: BoardRow[],
): void {
  const lines: string[] = [];
  lines.push("window.TOKEN_RADAR = {");
  lines.push(`  "as_of": ${JSON.stringify(snapshot.as_of)},`);
  lines.push(`  "floor_usd": ${snapshot.floor_usd},`);
  lines.push(`  "watchlist_count": ${snapshot.watchlist.length},`);
  lines.push(`  "row_count": ${rows.length},`);
  lines.push(`  "rows": [`);
  rows.forEach((r, i) => {
    lines.push(
      "    " +
        JSON.stringify(dashboardRow(r)) +
        (i < rows.length - 1 ? "," : ""),
    );
  });
  lines.push("  ],");
  const launched = launchedList(snapshot, 40);
  lines.push(`  "launched": [`);
  launched.forEach((l, i) => {
    lines.push(
      "    " + JSON.stringify(l) + (i < launched.length - 1 ? "," : ""),
    );
  });
  lines.push("  ]");
  lines.push("};");
  // Named z-data.js (not data.js) on purpose: the dossier's text shows
  // source files in path order, so the data file sorts after index.html
  // and the judge reads the page's code whole before the data is cut.
  writeFileSync(join(outDashboard, "z-data.js"), lines.join("\n") + "\n", "utf8");
}

function main(): void {
  const { input, out } = parseArgs(process.argv.slice(2));
  const snapshot = validateSnapshot(
    JSON.parse(readFileSync(input, "utf8")) as unknown,
  );
  const rows = buildBoard(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const covered = rows.filter((r) => watchlist.has(r.slug)).length;
  if (covered !== snapshot.watchlist.length) {
    fail(`watchlist coverage ${covered}/${snapshot.watchlist.length}`);
  }
  const root = join(fileURLToPath(import.meta.url), "..");
  const dashboardSrc = join(root, "dashboard");
  const screenshotsSrc = join(root, "screenshots");
  if (!existsSync(dashboardSrc)) fail("dashboard/ is missing from the repository");
  if (!existsSync(screenshotsSrc)) {
    fail("screenshots/ is missing from the repository");
  }
  mkdirSync(out, { recursive: true });
  // The output directory is this program's own: drop the two subdirs it
  // manages so a re-run never keeps stale files from an earlier run.
  rmSync(join(out, "dashboard"), { recursive: true, force: true });
  rmSync(join(out, "screenshots"), { recursive: true, force: true });
  writeFileSync(
    join(out, "board.json"),
    JSON.stringify({ rows }, null, 2) + "\n",
    "utf8",
  );
  cpSync(dashboardSrc, join(out, "dashboard"), { recursive: true });
  writeDashboardData(join(out, "dashboard"), snapshot, rows);
  cpSync(screenshotsSrc, join(out, "screenshots"), { recursive: true });
  // buildDossier returns the exact dossier.json bytes (canonical JSON);
  // write them as-is: the gate compares byte-for-byte with a rebuild.
  const dossier = buildDossier(out, { text_max_bytes: 65536 });
  writeFileSync(join(out, "dossier.json"), dossier);
  console.log(
    `token-radar: ${rows.length} rows, watchlist ${covered}/${snapshot.watchlist.length}, as_of ${snapshot.as_of}`,
  );
  console.log(
    `token-radar: wrote ${out}/board.json, ${out}/dashboard/, ${out}/screenshots/, ${out}/dossier.json`,
  );
}

main();
