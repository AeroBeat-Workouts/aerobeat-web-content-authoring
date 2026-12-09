// @ts-check

import assert from "node:assert/strict";
import { createReadStream, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { join, normalize } from "node:path";
import { chromium } from "playwright";

// Same static ESM server/Playwright boundary as validate-browser-indexeddb-callback-bounds.js.
const root = normalize(new URL("..", import.meta.url).pathname);
const fixture = process.env.AEROBEAT_REAL_PACKAGE_PATH ?? new URL("../../.mixed-direction-plan/.tmp/loaded-knee-retained304ea-playable.aeropkg", import.meta.url);
const fixtureBytes = readFileSync(fixture);
const server = createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  if (pathname === "/") { response.writeHead(200, { "content-type": "text/html" }); response.end('<!doctype html><link rel="icon" href="data:,"><title>Real package import</title>'); return; }
  if (pathname === "/fixture.aeropkg") { response.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" }); response.end(fixtureBytes); return; }
  const path = normalize(join(root, pathname.slice(1)));
  if (!path.startsWith(root) || !statSafe(path)) { response.writeHead(404).end(); return; }
  response.setHeader("Content-Type", "text/javascript; charset=utf-8");
  response.setHeader("Cache-Control", "no-store");
  if (pathname.startsWith("/src/")) {
    const source = readFileSync(path, "utf8");
    response.end(source.replaceAll('from "@aerobeat/web-hash"', 'from "/node_modules/@aerobeat/web-hash/src/index.js"')
      .replaceAll('from "@aerobeat/web-contracts/obstacle-contracts"', 'from "/node_modules/@aerobeat/web-contracts/src/obstacle-contracts.js"')
      .replaceAll('from "@aerobeat/web-contracts/note-palette-contracts"', 'from "/node_modules/@aerobeat/web-contracts/src/note-palette-contracts.js"')
      .replaceAll('from "@aerobeat/web-contracts/authored-timing"', 'from "/node_modules/@aerobeat/web-contracts/src/authored-timing.js"'));
    return;
  }
  createReadStream(path).pipe(response);
});
await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => resolve(undefined)); });
const address = server.address();
if (!address || typeof address === "string") throw new Error("real import server did not bind");
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  /** @type {string[]} */ const noise = [];
  page.on("console", (message) => { if (message.type() === "warning" || message.type() === "error") noise.push(`${message.type()}:${message.text()}`); });
  page.on("pageerror", (error) => noise.push(`pageerror:${error.message}`));
  await page.addInitScript(() => addEventListener("unhandledrejection", (event) => console.error(`unhandledrejection:${String(event.reason)}`)));
  await page.goto(`http://127.0.0.1:${address.port}/`, { waitUntil: "load" });
  const databaseName = `real-package-import-${Date.now()}`;
  const imported = await page.evaluate(async (name) => {
    // @ts-expect-error Browser-served module paths are intentionally unavailable to Node's checker.
    const [{ runImportChecks }, { createAeroWebContentAuthoringService }, { createIndexedDbPersistenceAdapter }] = await Promise.all([import("/scripts/validate-real-package-import.js"), import("/src/service.js"), import("/src/persistence.js")]);
    const bytes = new Uint8Array(await (await fetch("/fixture.aeropkg")).arrayBuffer());
    const service = createAeroWebContentAuthoringService({ persistence: createIndexedDbPersistenceAdapter({ databaseName: name }) });
    try { return await runImportChecks(service, bytes); } finally { service.destroy(); }
  }, databaseName);
  // A genuine document reload drops the JS module/service state; only browser IndexedDB remains.
  await page.reload({ waitUntil: "load" });
  const result = await page.evaluate(async ({ name, collectionId }) => {
    // @ts-expect-error Browser-served module paths are intentionally unavailable to Node's checker.
    const [{ checkStoredPackage, checkOrdinaryImport, checkNoAudioImport }, { createAeroWebContentAuthoringService }, { createIndexedDbPersistenceAdapter }] = await Promise.all([import("/scripts/validate-real-package-import.js"), import("/src/service.js"), import("/src/persistence.js")]);
    const bytes = new Uint8Array(await (await fetch("/fixture.aeropkg")).arrayBuffer());
    const service = createAeroWebContentAuthoringService({ persistence: createIndexedDbPersistenceAdapter({ databaseName: name }) });
    try {
      const collection = await service.getCollection(collectionId);
      if (collection?.packages.length !== 1) throw new Error("real Chromium reload lost imported collection");
      await checkStoredPackage(service, bytes, collection.packages[0].packageKey);
      const ordinaryHandle = await checkOrdinaryImport(service, bytes);
      const noAudioHandle = await checkNoAudioImport(service, bytes);
      return { ordinaryHandle, noAudioHandle, collectionId: collection.collectionId };
    } finally { service.destroy(); }
  }, { name: databaseName, collectionId: imported.collectionId });
  await page.reload({ waitUntil: "load" });
  await page.evaluate(async ({ name, handle, noAudioHandle }) => {
    // @ts-expect-error Browser-served module paths are intentionally unavailable to Node's checker.
    const [{ checkStoredPackage, withoutSidecar, withoutAudio }, { createAeroWebContentAuthoringService }, { createIndexedDbPersistenceAdapter }] = await Promise.all([import("/scripts/validate-real-package-import.js"), import("/src/service.js"), import("/src/persistence.js")]);
    const bytes = new Uint8Array(await (await fetch("/fixture.aeropkg")).arrayBuffer());
    const service = createAeroWebContentAuthoringService({ persistence: createIndexedDbPersistenceAdapter({ databaseName: name }) });
    try {
      await checkStoredPackage(service, await withoutSidecar(bytes), handle);
      await checkStoredPackage(service, await withoutAudio(bytes), noAudioHandle);
    } finally { service.destroy(); }
    await new Promise((resolve, reject) => { const request = indexedDB.deleteDatabase(name); request.onsuccess = () => resolve(undefined); request.onerror = () => reject(request.error); request.onblocked = () => reject(new Error("test database deletion blocked")); });
  }, { name: databaseName, handle: result.ordinaryHandle, noAudioHandle: result.noAudioHandle });
  assert.equal(imported.rejected, 5);
  assert.deepEqual(noise, [], "real Chromium import must emit zero pageerror, unhandledrejection, warning or error noise");
  console.log(JSON.stringify({ realChromiumPackageImport: "PASS", metadata: [1, 2], documentReloads: 2, rejectedWithoutWrites: imported.rejected, audioAndExports: "byte-identical", noAudio: "PASS", duplicatePreservation: "PASS", distinctSidecarTransports: "PASS", fixture: "real audio; synthetic charts/analysis; not physical acceptance" }));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}

/** @param {string} path */
function statSafe(path) { try { return statSync(path).isFile(); } catch { return false; } }
