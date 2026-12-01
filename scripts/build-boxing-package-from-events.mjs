#!/usr/bin/env node
// @ts-nocheck
/**
 * Research tool: build an AeroBeat song package (v6, AEROPKG1) whose Boxing charts
 * replay an exact list of timed events, with no converter dropping or respacing.
 *
 *   node scripts/build-boxing-package-from-events.mjs --events events.json \
 *     --audio song.egg --out /tmp/out.aeropkg [--name "Song"] [--bpm 60] \
 *     [--difficulty Expert] [--njs 10] [--offset 0] [--obstacle-default-sec 1]
 *
 * events.json: { "songName"?: "...", "events": [ { "t": 12.34, "type": "straight"|"hook"|
 *   "uppercut"|"guard"|"squat"|"weave_left"|"weave_right", "side": "left"|"right"|null,
 *   "cell"?: 0-11 (top-left 4x3 athlete grid), "end"?: seconds (dodges), "id"?: "..." } ] }
 *
 * Approach: convertDifficulty() builds a valid scaffold from a tiny seed (one note plus one
 * obstacle of each dodge type, so real converter obstacle beats can be harvested as templates).
 * Each Boxing chart's beats are then replaced with the mapped events using the converter's
 * placement rules (src/converter.js spatialTarget/acceptedSubcells/emitGuard; those helpers are
 * not exported, so the few lines are mirrored below). Hashes are recomputed, the package is
 * validated by both the authoring and runtime validators, exported as AEROPKG1, re-parsed, and
 * loaded through the real content runtime's loadPackage (the path selectContent({kind:"direct"})
 * uses). Writes <out> and <out>.load.js (browser-console loader snippet).
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { basename, extname } from "node:path";
import { parseArgs } from "node:util";
import {
  canonicalJson, convertDifficulty, deriveBeatSaberSpawnTiming, exportAuthoredPackage,
  inspectAuthoredPackageExport, parseBeatMapDifficulty, prefixedSha256, validateAuthoredPackage
} from "../src/index.js";
import { createAeroContentRuntime, validateRuntimePackage } from "@aerobeat/web-content";
import { parseAeroPackage } from "../../aerobeat-web-content/src/assets.js";

// Frozen contract values (src/definitions.js).
const timingWindowMs = 180;
const freshnessMs = 150;
const straightQualificationMs = 100;
const punchFamilies = ["straight", "hook", "uppercut"];
const dodgeTypes = ["squat", "weave_left", "weave_right"];
const allTypes = [...punchFamilies, "guard", ...dodgeTypes];

const { values: args } = parseArgs({ options: {
  events: { type: "string" }, audio: { type: "string" }, out: { type: "string" }, name: { type: "string" },
  bpm: { type: "string", default: "60" }, difficulty: { type: "string", default: "Expert" },
  njs: { type: "string", default: "10" }, offset: { type: "string", default: "0" },
  "obstacle-default-sec": { type: "string", default: "1" }, help: { type: "boolean", short: "h" }
} });
if (args.help || !args.events || !args.audio || !args.out) {
  console.error("usage: build-boxing-package-from-events.mjs --events events.json --audio song.ogg|egg|mp3 --out out.aeropkg [--name \"Song\"] [--bpm 60] [--difficulty Expert] [--njs 10] [--offset 0] [--obstacle-default-sec 1]");
  process.exit(args.help ? 0 : 2);
}
const fail = (message, detail) => { console.error(`ERROR: ${message}`); if (detail !== undefined) console.error(typeof detail === "string" ? detail : JSON.stringify(detail, null, 2)); process.exit(1); };
const bpm = Number(args.bpm); const njs = Number(args.njs); const jumpOffset = Number(args.offset); const defaultDodgeSec = Number(args["obstacle-default-sec"]);
if (!(bpm > 0) || !(njs > 0) || !Number.isFinite(jumpOffset) || !(defaultDodgeSec > 0)) fail("--bpm, --njs, --obstacle-default-sec must be positive numbers and --offset finite");
const toBeat = (seconds) => Math.round(seconds * bpm / 60 * 1e6) / 1e6;

// ---------- inputs ----------
const eventsBytes = await readFile(args.events);
let eventsDoc; try { eventsDoc = JSON.parse(eventsBytes.toString("utf8")); } catch (error) { fail(`events file is not JSON: ${error.message}`); }
const inputEvents = Array.isArray(eventsDoc) ? eventsDoc : eventsDoc?.events;
if (!Array.isArray(inputEvents) || inputEvents.length === 0) fail("events file must contain a non-empty events array");
const songName = args.name ?? eventsDoc.songName ?? basename(args.events, extname(args.events));
const audioBytes = new Uint8Array(await readFile(args.audio));
const audioExt = extname(args.audio).slice(1).toLowerCase();
if (!["ogg", "egg", "mp3", "wav", "m4a", "aac", "flac", "webm"].includes(audioExt)) fail(`unsupported audio extension .${audioExt}`);
const audioPath = `song.${audioExt}`; // export lowercases asset paths; keep the declaration identical
const audioHex = createHash("sha256").update(audioBytes).digest("hex");
let audioDurationSec;
try { audioDurationSec = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", args.audio], { encoding: "utf8" }).trim()); } catch (error) { fail(`ffprobe failed: ${error.message}`); }
if (!(audioDurationSec > 0)) fail("could not read audio duration with ffprobe");
const eventsHex = createHash("sha256").update(eventsBytes).digest("hex");

// ---------- normalize events ----------
const usedIds = new Set();
const events = inputEvents.map((raw, index) => {
  const where = `events[${index}]`;
  if (!raw || typeof raw !== "object") fail(`${where} must be an object`);
  const t = Number(raw.t); const type = String(raw.type);
  if (!Number.isFinite(t) || t < 0) fail(`${where}.t must be a non-negative number of seconds`);
  if (!allTypes.includes(type)) fail(`${where}.type must be one of ${allTypes.join(", ")}`);
  if (t > audioDurationSec) console.warn(`WARN: ${where}.t=${t} is after the audio end (${audioDurationSec}s)`);
  let side = raw.side ?? null;
  if (punchFamilies.includes(type)) { if (side !== "left" && side !== "right") fail(`${where}.side must be left or right for ${type}`); }
  else side = null;
  const cell = raw.cell ?? null;
  if (cell !== null && !(Number.isInteger(cell) && cell >= 0 && cell <= 11)) fail(`${where}.cell must be an integer 0..11`);
  let end = null;
  if (dodgeTypes.includes(type)) { end = raw.end === undefined || raw.end === null ? t + defaultDodgeSec : Number(raw.end); if (!(end > t)) fail(`${where}.end must be after t`); }
  const id = raw.id === undefined || raw.id === null ? `ev${String(index).padStart(4, "0")}` : String(raw.id);
  if (!/^[0-9A-Za-z_.:-]{1,200}$/u.test(id) || usedIds.has(id)) fail(`${where}.id must be unique and match [0-9A-Za-z_.:-]{1,200}`);
  usedIds.add(id);
  return { index, t, type, side, cell, end, id };
});

// ---------- scaffold via the real converter ----------
const zeroHash = `sha256:${eventsHex}`;
const options = {
  difficulty: args.difficulty, songToken: songName, songName, bpm, noteJumpMovementSpeed: njs, noteJumpStartBeatOffset: jumpOffset,
  spawnTiming: deriveBeatSaberSpawnTiming(bpm, njs, jumpOffset), sourceProvider: "local", sourceId: `events-${eventsHex.slice(0, 16)}`,
  sourceVersionHash: eventsHex.slice(0, 40), sourceInfoFormat: "v2", sourceInfoVersion: "2.1.0", sourceInfoHash: zeroHash,
  sourceDifficultyPath: basename(args.events), sourceBeatmapFormat: "v3", sourceBeatmapVersion: "3.3.0", sourceDifficultyHash: zeroHash,
  notePalette: null, audioPath, audioContentHash: `sha256:${audioHex}`
};
// Seed: one note + one obstacle per dodge type, spaced past the converter's obstacle cooldown,
// so the scaffold carries real converter-emitted obstacle beats to use as templates.
const spacing = Math.ceil(10 * bpm / 60); // > 4 s cooldown + 3 s max duration, in beats
const seed = parseBeatMapDifficulty(JSON.stringify({ version: "3.3.0",
  colorNotes: [{ b: 1, x: 1, y: 1, c: 0, d: 8 }],
  obstacles: [{ b: spacing, d: 1, x: 0, y: 2, w: 4, h: 1 }, { b: spacing * 2, d: 1, x: 2, y: 0, w: 2, h: 5 }, { b: spacing * 3, d: 1, x: 0, y: 0, w: 2, h: 5 }]
}), "v3");
let scaffold;
try { scaffold = await convertDifficulty(seed, options); } catch (error) { fail(`convertDifficulty scaffold failed: ${error.message}`); }
const pkg = JSON.parse(JSON.stringify(scaffold.package));
const boxingCharts = pkg.charts.filter((chart) => chart.mode === "boxing");
if (boxingCharts.length !== 2) fail(`scaffold has ${boxingCharts.length} Boxing charts, expected no-knee + knee`);
const obstacleTemplates = new Map();
for (const beat of boxingCharts[0].beats) if (dodgeTypes.includes(beat.type)) obstacleTemplates.set(beat.type, beat);
for (const type of dodgeTypes) if (!obstacleTemplates.has(type)) fail(`scaffold did not emit a ${type} obstacle template`, boxingCharts[0].beats.map((beat) => beat.type));

// ---------- converter placement rules (mirrors src/converter.js, not exported) ----------
// converter.js acceptedSubcells(): 2x2 subcells of the cell, plus one inward margin column for straights.
function acceptedSubcells(cell, family, hand) { const row = Math.floor(cell / 4), column = cell % 4, result = []; for (const subRow of [row * 2, row * 2 + 1]) { result.push(subRow * 8 + column * 2, subRow * 8 + column * 2 + 1); if (family === "straight") { const margin = hand === "left" ? column * 2 + 2 : column * 2 - 1; if (margin >= 0 && margin < 8) result.push(subRow * 8 + margin); } } return result.sort((a, b) => a - b); }
// converter.js spatialTarget() with default settings (no opposite lanes); an explicit cell overrides the target cell.
function spatialTarget(family, hand, cell, where) {
  let targetCell; let sourceCell = -1; let direction = "";
  if (family === "straight") targetCell = cell ?? (hand === "left" ? 1 : 2);
  else if (family === "hook") {
    targetCell = cell ?? (1 * 4 + (hand === "left" ? 2 : 1));
    direction = hand === "left" ? "right" : "left";
    const sourceColumn = (targetCell % 4) + (hand === "left" ? -1 : 1);
    if (sourceColumn < 0 || sourceColumn > 3) fail(`${where}: ${hand} hook needs a source column ${hand === "left" ? "left" : "right"} of cell ${targetCell}`);
    sourceCell = Math.floor(targetCell / 4) * 4 + sourceColumn;
  } else {
    targetCell = cell ?? (1 * 4 + (hand === "left" ? 1 : 2));
    if (Math.floor(targetCell / 4) > 1) fail(`${where}: uppercut target row must be 0 or 1 (cell 0..7)`);
    direction = "up"; sourceCell = targetCell + 4;
  }
  const result = { targetCell, acceptedSubcells: acceptedSubcells(targetCell, family, hand), sourceCell };
  if (direction) result.entryDirection = direction;
  if (family === "straight") Object.assign(result, { qualificationMs: straightQualificationMs, semanticQualification: "straight" });
  return result;
}

const beats = []; const traceEvents = [];
for (const event of events) {
  const where = `events[${event.index}]`; const start = toBeat(event.t);
  const sourceEventIds = [`event-${event.id}`];
  const eventId = `boxing-${event.type.replaceAll("_", "-")}${event.side ? `-${event.side}` : ""}-${event.id}`;
  if (punchFamilies.includes(event.type)) {
    const target = spatialTarget(event.type, event.side, event.cell, where);
    beats.push({ start, type: `${event.type}_${event.side}`, eventId, sourceEventIds, spatialTarget: target, timingWindowMs, evidenceFreshnessMs: freshnessMs });
    traceEvents.push({ sourceEventIds, eventId, start, action: "emit", kind: "punch", family: event.type, hand: event.side, sourceDirection: 8, generatedDirection: target.entryDirection ?? "semantic_straight", target });
  } else if (event.type === "guard") {
    // converter.js emitGuard()/chooseGuardPair(): bottom row, spacing 0.25 -> cells 9/10.
    const leftCell = 9, rightCell = 10;
    beats.push({ start, type: "guard", eventId, sourceEventIds, guardTarget: { leftCell, rightCell, sourcePair: [leftCell, rightCell], spacing: 0.25 }, checkpoint: { kind: "instantaneous", freshnessMs, timingWindowMs }, timingWindowMs, evidenceFreshnessMs: freshnessMs });
    traceEvents.push({ sourceEventIds, eventId, start, action: "emit", kind: "guard", sourcePair: [leftCell, rightCell], generatedPair: [leftCell, rightCell] });
  } else {
    // converter.js obstacle emission: canonical per-type geometry; clone a real emitted beat.
    const template = obstacleTemplates.get(event.type); const end = toBeat(event.end);
    const beat = { ...JSON.parse(JSON.stringify(template)), start, end, eventId, sourceEventIds };
    beats.push(beat);
    traceEvents.push({ sourceEventIds, start, end, action: "emit", kind: "obstacle_checkpoint", type: event.type, sourceGeometry: beat.sourceGeometry, gameplayGeometry: beat.gameplayGeometry, gridMask: beat.gridMask, blockedCells: beat.blockedCells, noseSafeCells: beat.checkpoint.noseSafeCells });
  }
}
beats.sort((left, right) => left.start - right.start || left.eventId.localeCompare(right.eventId));
traceEvents.sort((left, right) => left.start - right.start || String(left.eventId).localeCompare(String(right.eventId)));

// Overlap warnings only (exact replay is the goal; nothing is dropped or moved).
const sortedDodges = beats.filter((beat) => dodgeTypes.includes(beat.type));
for (let index = 1; index < sortedDodges.length; index += 1) if (sortedDodges[index].start < sortedDodges[index - 1].end) console.warn(`WARN: dodges ${sortedDodges[index - 1].eventId} and ${sortedDodges[index].eventId} overlap (converter would allow only one obstacle at a time)`);
for (const beat of beats) if (!dodgeTypes.includes(beat.type) && sortedDodges.some((dodge) => beat.start >= dodge.start && beat.start <= dodge.end)) console.warn(`WARN: ${beat.eventId} lands inside a dodge window (converter would drop it)`);

// ---------- splice into both Boxing charts, recompute hashes ----------
for (const chart of boxingCharts) {
  chart.beats = JSON.parse(JSON.stringify(beats));
  chart.prototype.contentHash = await prefixedSha256(canonicalJson({ beats: chart.beats, sourceHash: chart.prototype.sourceHash, rulesetId: chart.prototype.rulesetId }));
  const trace = pkg.conversionTrace.boxing.find((entry) => entry.chartId === chart.chartId);
  if (!trace) fail(`no conversion trace for ${chart.chartId}`);
  trace.contentHash = chart.prototype.contentHash;
  trace.events = JSON.parse(JSON.stringify(traceEvents));
  trace.optimizer = { ...trace.optimizer, selectedStableIds: [], exactEventReplay: true };
}
pkg.song.durationSec = Math.ceil(audioDurationSec);
pkg.song.audio = { filePath: audioPath, contentHash: `sha256:${audioHex}` };
const packageHash = await prefixedSha256(canonicalJson(pkg));

// ---------- validate ----------
const authoring = await validateAuthoredPackage(pkg);
console.log(`validateAuthoredPackage: valid=${authoring.valid} issues=${authoring.issues.length}`);
if (!authoring.valid) fail("authoring validator rejected the package", authoring.issues);
let runtime;
try { runtime = await validateRuntimePackage(pkg, { declaredPackageHash: packageHash }); } catch (error) { fail(`validateRuntimePackage rejected the package: [${error.code ?? "error"}] ${error.message}`); }
console.log(`validateRuntimePackage: ok packageId=${runtime.packageId} variants=${runtime.variants.map((variant) => variant.rulesetId).join(",")}`);

// ---------- export + round trip ----------
const exported = await exportAuthoredPackage({ package: pkg, packageHash, assets: [{ path: audioPath, bytes: audioBytes }] });
const inspected = await inspectAuthoredPackageExport(exported.bytes);
const parsed = await parseAeroPackage(exported.bytes);
if (parsed.packageHash !== packageHash || canonicalJson(parsed.package) !== canonicalJson(pkg)) fail("parseAeroPackage round trip does not match the authored package");
console.log(`exportAuthoredPackage: ${exported.byteLength} bytes; inspect assets=${inspected.assets.map((asset) => `${asset.path}:${asset.byteLength}`).join(",")}; parseAeroPackage round trip ok`);
// Same call the game makes for selectContent({kind:"direct"}): content.loadPackage({package, assets}).
const contentRuntime = createAeroContentRuntime();
try {
  await contentRuntime.loadPackage({ package: parsed.package, assets: parsed.assets.map((asset) => ({ path: asset.path, hash: asset.hash, bytes: asset.bytes })) });
  const snapshot = contentRuntime.getSnapshot();
  if (snapshot.state !== "ready") fail(`content runtime did not reach ready: ${snapshot.state}`, snapshot.error ?? snapshot);
  console.log(`content runtime loadPackage: state=${snapshot.state} variants=${snapshot.variants.map((variant) => `${variant.rulesetId}`).join(",")}`);
} catch (error) { fail(`content runtime loadPackage rejected the package: [${error.code ?? "error"}] ${error.message}`); }
finally { contentRuntime.dispose?.(); contentRuntime.destroy?.(); }

await writeFile(args.out, exported.bytes);
await writeFile(`${args.out}.load.js`, loaderSnippet(basename(args.out), pkg.packageId));
const counts = beats.reduce((map, beat) => ({ ...map, [beat.type]: (map[beat.type] ?? 0) + 1 }), {});
console.log(`wrote ${args.out} (${exported.byteLength} bytes, packageHash ${packageHash})`);
console.log(`wrote ${args.out}.load.js`);
console.log(`Boxing beats per chart: ${beats.length} ${JSON.stringify(counts)}; bpm=${bpm}; durationSec=${pkg.song.durationSec}; charts=${boxingCharts.map((chart) => chart.chartId).join(", ")}`);

function loaderSnippet(fileName, packageId) {
  return `// AeroBeat browser-console loader for ${fileName} (package ${packageId}).
// Paste into the DevTools console of the running AeroBeat page, then either:
//   await loadAeroPkg("https://host/path/${fileName}")   // CORS-readable URL
//   await loadAeroPkg()                                   // opens a file picker (needs a user gesture in some browsers)
// The game does not expose its AEROPKG1 parser on window, so the framing is parsed here:
//   "AEROPKG1" | u32 LE metadata length | canonical JSON {schema, version, packageHash, package, assets:[{path,offset,byteLength,sha256}]} | asset bytes
// then handed to the public API: aero-game.selectContent({kind:"direct", package:{package, assets:[{path, hash, bytes}]}}).
// The game's content runtime re-validates the package and re-checks every asset SHA-256.
async function loadAeroPkg(url) {
  const bytes = new Uint8Array(url ? await (await fetch(url)).arrayBuffer() : await pickFile());
  const magic = new TextDecoder().decode(bytes.subarray(0, 8));
  if (magic !== "AEROPKG1") throw new Error("Not an AEROPKG1 file: " + magic);
  const metadataLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  const metadata = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(12, 12 + metadataLength)));
  const dataStart = 12 + metadataLength;
  const assets = metadata.assets.map((entry) => ({ path: entry.path, hash: entry.sha256, bytes: bytes.slice(dataStart + entry.offset, dataStart + entry.offset + entry.byteLength) }));
  const game = document.querySelector("aero-game");
  if (!game) throw new Error("<aero-game> element not found on this page");
  const snapshot = await game.selectContent({ kind: "direct", package: { package: metadata.package, assets } });
  const boxing = game.graph?.content?.getSnapshot?.().variants?.filter((variant) => variant.mode === "boxing").map((variant) => variant.variantId + " (" + variant.rulesetId + ")");
  console.log("Loaded", metadata.package.packageId, "Boxing variants:", boxing, "- pick one with game.selectVariant(variantId)");
  return snapshot;
}
function pickFile() {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: ".aeropkg" });
    input.onchange = async () => input.files?.[0] ? resolve(await input.files[0].arrayBuffer()) : reject(new Error("No file chosen"));
    input.click();
  });
}
`;
}
