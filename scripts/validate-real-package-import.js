// @ts-check

import { createAeroWebContentAuthoringService } from "../src/service.js";
import { createMemoryPersistenceAdapter, createIndexedDbPersistenceAdapter } from "../src/persistence.js";
import { canonicalJson, prefixedSha256, deepFreeze } from "../src/canonical.js";
import { inspectAuthoredPackageExport, exportAuthoredPackage } from "../src/export.js";

/** @typedef {ReturnType<typeof createAeroWebContentAuthoringService>} Service */

/** Shared checks run against the actual service in Node and Chromium, not a store simulation.
 * @param {Uint8Array} bytes
 */
export function unpackFixture(bytes) {
  const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  return { metadata: JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + length))), dataStart: 12 + length };
}

/** @param {Uint8Array} original @param {Record<string, unknown>} metadata */
function reframe(original, metadata) {
  const header = new TextEncoder().encode(canonicalJson(metadata));
  const tail = original.subarray(unpackFixture(original).dataStart);
  const bytes = new Uint8Array(12 + header.length + tail.length);
  bytes.set(original.subarray(0, 8)); new DataView(bytes.buffer).setUint32(8, header.length, true);
  bytes.set(header, 12); bytes.set(tail, 12 + header.length); return bytes;
}

/** @param {unknown} condition @param {string} message @returns {asserts condition} */
function expect(condition, message) { if (!condition) throw new Error(message); }
/** @param {Uint8Array} actual @param {Uint8Array} expected @param {string} message */
function sameBytes(actual, expected, message) { expect(actual.length === expected.length && actual.every((value, index) => value === expected[index]), message); }

/** @param {Service} service */
async function snapshot(service) {
  const packages = await service.listPackages();
  const exports = [];
  for (const entry of packages) exports.push(Array.from((await service.exportPackage(entry.key)).bytes));
  return canonicalJson({ packages, collections: await service.listCollections(), exports });
}

/** Verify bytes, hashes, audio, annotation phase/ID values and genuine collection selection.
 * @param {Service} service @param {Uint8Array} bytes @param {Parameters<Service['loadPackage']>[0]} handle
 */
export async function checkStoredPackage(service, bytes, handle) {
  const { metadata, dataStart } = unpackFixture(bytes);
  const loaded = await service.loadPackage(handle);
  expect(canonicalJson(loaded.package) === canonicalJson(metadata.package), "stored chart/package data changed");
  expect(`sha256:${loaded.handle.packageHash.value}` === metadata.packageHash, "stored package hash changed");
  if (metadata.version === 2) {
    expect(Object.hasOwn(loaded, "musicalVariants"), "loadPackage lost musicalVariants");
    expect(canonicalJson(Reflect.get(loaded, "musicalVariants")) === canonicalJson(metadata.musicalVariants), "sidecar phases, IDs or bindings changed");
  } else expect(!Object.hasOwn(loaded, "musicalVariants"), "ordinary package acquired a sidecar");
  expect(canonicalJson([...loaded.assetPaths].sort()) === canonicalJson(metadata.assets.map((asset) => asset.path).sort()), "asset paths changed");
  for (const asset of metadata.assets) {
    sameBytes(await service.readAsset(handle, asset.path), bytes.subarray(dataStart + asset.offset, dataStart + asset.offset + asset.byteLength), `asset bytes changed: ${asset.path}`);
  }
  const exported = await service.exportPackage(handle);
  sameBytes(exported.bytes, bytes, `metadata-v${metadata.version} export is not byte-identical`);
  const inspected = await inspectAuthoredPackageExport(exported.bytes);
  expect(inspected.version === metadata.version && inspected.packageHash === metadata.packageHash, "export metadata version/hash changed");
}

/** Import one package, exercise rejected writes with an existing collection, then reload via a real handle.
 * @param {Service} service @param {Uint8Array} bytes
 */
export async function runImportChecks(service, bytes) {
  await inspectAuthoredPackageExport(bytes);
  const { metadata } = unpackFixture(bytes);
  expect(metadata.version === 2 && metadata.musicalVariants, "fixture must contain a metadata-v2 sidecar");
  expect(metadata.assets.some((asset) => asset.byteLength > 0), "fixture must contain nonempty real audio");
  const original = Uint8Array.from(bytes);
  const result = await service.importPackage(bytes);
  sameBytes(bytes, original, "import mutated caller bytes");
  expect(result.packages.length === 1 && result.defaultPackage === result.packages[0], "import must return one genuine default package row");
  const selected = await service.getCollection(result.collection.collectionId);
  expect(selected?.packages.length === 1, "imported collection cannot be selected");
  expect(selected.packages[0].packageKey === result.defaultPackage.handle.key, "collection resolved a different package");
  await checkStoredPackage(service, bytes, selected.packages[0].packageKey);
  const before = await snapshot(service);
  const duplicate = await service.importPackage(Uint8Array.from(bytes));
  expect(duplicate.collection.collectionId === result.collection.collectionId && duplicate.defaultPackage.handle.key === result.defaultPackage.handle.key, "identical import changed collection/package identity");
  expect(await snapshot(service) === before, "identical import changed original records or collection");
  const badAsset = Uint8Array.from(bytes); badAsset[badAsset.length - 1] ^= 1;
  const badPackage = structuredClone(metadata); badPackage.package.songName += " corrupted";
  const badBinding = structuredClone(metadata);
  const binding = badBinding.musicalVariants.chartBindings.find((entry) => entry.packageId === metadata.package.packageId);
  expect(binding, "fixture sidecar does not bind its package");
  binding.packageHash = `sha256:${"0".repeat(64)}`;
  const strictPackage = structuredClone(metadata);
  strictPackage.version = 1;
  delete strictPackage.musicalVariants;
  strictPackage.package.unexpectedImportRegression = true;
  strictPackage.packageHash = await prefixedSha256(canonicalJson(strictPackage.package));
  const strictBytes = reframe(bytes, strictPackage);
  await inspectAuthoredPackageExport(strictBytes); // Framing and hashes are valid; service must still enforce strict v6.
  const aborted = new AbortController(); aborted.abort();
  const cases = [
    { name: "strict v6 unknown field with valid hash", bytes: strictBytes, code: "package_invalid" },
    { name: "asset hash", bytes: badAsset, code: "export_asset_hash_mismatch" },
    { name: "package hash", bytes: reframe(bytes, badPackage), code: "export_package_hash_mismatch" },
    { name: "sidecar binding", bytes: reframe(bytes, badBinding) },
    { name: "pre-abort", bytes, options: { signal: aborted.signal }, code: "operation_aborted" }
  ];
  for (const entry of cases) {
    let caught = false;
    try { await service.importPackage(entry.bytes, entry.options); }
    catch (error) {
      caught = true;
      if (entry.code) expect(error !== null && typeof error === "object" && Reflect.get(error, "code") === entry.code, `${entry.name} rejected with wrong error: ${String(error)}`);
    }
    expect(caught, `${entry.name} was accepted`);
    expect(await snapshot(service) === before, `${entry.name} changed previous records/collections/exports`);
  }
  return { handle: result.defaultPackage.handle, collectionId: result.collection.collectionId, rejected: cases.length };
}

/** Build an ordinary no-sidecar container from the same validated package and exact audio.
 * @param {Uint8Array} bytes
 */
export async function withoutSidecar(bytes) {
  const { metadata, dataStart } = unpackFixture(bytes);
  const assets = metadata.assets.map((asset) => ({ path: asset.path, bytes: bytes.slice(dataStart + asset.offset, dataStart + asset.offset + asset.byteLength) }));
  return (await exportAuthoredPackage({ package: metadata.package, packageHash: metadata.packageHash, assets })).bytes;
}

/** @param {Service} service @param {Uint8Array} bytes */
export async function checkOrdinaryImport(service, bytes) {
  const ordinary = await withoutSidecar(bytes);
  const result = await service.importPackage(ordinary);
  await checkStoredPackage(service, ordinary, result.defaultPackage.handle);
  const original = await service.importPackage(bytes);
  expect(original.collection.collectionId !== result.collection.collectionId && original.defaultPackage.handle.key !== result.defaultPackage.handle.key, "v1/v2 transports with the same package hash collided");
  expect(original.defaultPackage.handle.packageHash.value === result.defaultPackage.handle.packageHash.value, "sidecar changed the underlying song package hash");
  await checkStoredPackage(service, bytes, original.defaultPackage.handle);
  await checkStoredPackage(service, ordinary, result.defaultPackage.handle);
  const { metadata } = unpackFixture(bytes);
  // Selecting fewer optional knee profiles changes only the sidecar, never song/chart hashes.
  expect(metadata.musicalVariants.kneePlans?.length > 1, "fixture must contain multiple selectable knee profiles");
  const alternateMetadata = structuredClone(metadata);
  alternateMetadata.musicalVariants.kneePlans = alternateMetadata.musicalVariants.kneePlans.slice(0, 1);
  const alternateBytes = reframe(bytes, alternateMetadata);
  const alternate = await service.importPackage(alternateBytes);
  expect(alternate.collection.collectionId !== original.collection.collectionId && alternate.defaultPackage.handle.key !== original.defaultPackage.handle.key, "distinct sidecars with the same song hash collided");
  expect(alternate.defaultPackage.handle.packageHash.value === original.defaultPackage.handle.packageHash.value, "sidecar selection changed song hash");
  await checkStoredPackage(service, alternateBytes, alternate.defaultPackage.handle);
  await checkStoredPackage(service, bytes, original.defaultPackage.handle);
  await checkStoredPackage(service, ordinary, result.defaultPackage.handle);
  return result.defaultPackage.handle;
}

/** @param {Uint8Array} bytes */
export async function withoutAudio(bytes) {
  const { metadata } = unpackFixture(bytes);
  const packageValue = structuredClone(metadata.package);
  delete packageValue.song.audio;
  return (await exportAuthoredPackage({ package: packageValue, packageHash: await prefixedSha256(canonicalJson(packageValue)), assets: [] })).bytes;
}

/** @param {Service} service @param {Uint8Array} bytes */
export async function checkNoAudioImport(service, bytes) {
  const empty = await withoutAudio(bytes);
  const result = await service.importPackage(empty);
  await checkStoredPackage(service, empty, result.defaultPackage.handle);
  const before = await snapshot(service);
  const duplicate = await service.importPackage(empty);
  expect(duplicate.collection.collectionId === result.collection.collectionId, "duplicate no-audio import changed collection identity");
  expect(await snapshot(service) === before, "duplicate no-audio import changed original records");
  return result.defaultPackage.handle;
}

/** Exercise each real adapter's direct put boundary, independently of service.importPackage.
 * @param {ReturnType<typeof createMemoryPersistenceAdapter> | ReturnType<typeof createIndexedDbPersistenceAdapter>} adapter
 * @param {Uint8Array} bytes
 */
async function checkDirectPut(adapter, bytes) {
  const { metadata, dataStart } = unpackFixture(bytes);
  /** @type {import('../src/persistence.js').StoredPackageRecord} */
  const record = {
    key: `direct-put-${metadata.package.packageId}`, package: structuredClone(metadata.package), packageHash: metadata.packageHash,
    assets: metadata.assets.map((asset) => ({ path: asset.path, bytes: bytes.slice(dataStart + asset.offset, dataStart + asset.offset + asset.byteLength) })),
    sourceCache: [], createdAtMs: 1234, schemaVersion: adapter.schemaVersion, writeToken: "direct-put-regression",
    musicalVariants: structuredClone(metadata.musicalVariants)
  };
  const original = JSON.stringify(record);
  deepFreeze(record);
  await adapter.put(record);
  expect(JSON.stringify(record) === original, "direct put mutated frozen caller record/sidecar/audio");
  const stored = await adapter.getForExport(record.key);
  expect(stored, "direct put did not store record");
  expect(canonicalJson(stored.musicalVariants) === canonicalJson(metadata.musicalVariants), "direct put lost exact sidecar");
  sameBytes((await exportAuthoredPackage({ package: stored.package, packageHash: stored.packageHash, assets: stored.assets, musicalVariants: stored.musicalVariants })).bytes, bytes, "direct put export differs from original transport");
  const before = JSON.stringify({ rows: await adapter.list(), collections: await adapter.listCollections(), stored });
  const badBinding = structuredClone(metadata.musicalVariants);
  badBinding.chartBindings.find((entry) => entry.packageId === metadata.package.packageId).packageHash = `sha256:${"0".repeat(64)}`;
  const invalid = [
    { name: "binding", record: { ...record, musicalVariants: badBinding } },
    { name: "unknown sidecar field", record: { ...record, musicalVariants: { ...metadata.musicalVariants, unexpected: true } } },
    { name: "unknown record field", record: { ...record, unexpected: true } }
  ];
  for (const entry of invalid) {
    let rejected = false;
    try { await adapter.put(entry.record); } catch { rejected = true; }
    expect(rejected, `direct put accepted ${entry.name}`);
    const after = JSON.stringify({ rows: await adapter.list(), collections: await adapter.listCollections(), stored: await adapter.getForExport(record.key) });
    expect(after === before, `rejected direct put ${entry.name} changed stored records`);
    expect(JSON.stringify(record) === original, `rejected direct put ${entry.name} mutated original input`);
  }
  return { immutableInput: "PASS", exactExport: "PASS", rejected: invalid.length };
}

// Dynamic Node-only dependencies keep these exact checks importable by the existing browser runner pattern.
if (typeof process !== "undefined" && process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const { readFile } = await import("node:fs/promises");
  const { indexedDB } = await import("fake-indexeddb");
  const fixturePath = process.env.AEROBEAT_REAL_PACKAGE_PATH ?? new URL("../../.mixed-direction-plan/.tmp/loaded-knee-retained304ea-playable.aeropkg", import.meta.url);
  const bytes = new Uint8Array(await readFile(fixturePath));
  const outputs = [];
  for (const kind of ["memory", "fake-indexeddb"]) {
    const databaseName = `real-import-${kind}-${Date.now()}`;
    const adapter = () => kind === "memory" ? createMemoryPersistenceAdapter() : createIndexedDbPersistenceAdapter({ indexedDB, databaseName });
    const persistence = adapter();
    let service = createAeroWebContentAuthoringService({ persistence });
    try {
      const imported = await runImportChecks(service, bytes);
      const directPut = await checkDirectPut(persistence, bytes);
      if (kind === "fake-indexeddb") {
        service.destroy();
        service = createAeroWebContentAuthoringService({ persistence: adapter() });
        const collection = await service.getCollection(imported.collectionId);
        expect(collection?.packages.length === 1, "IndexedDB reload lost collection");
        await checkStoredPackage(service, bytes, collection.packages[0].packageKey);
      }
      await checkOrdinaryImport(service, bytes);
      const noAudioHandle = await checkNoAudioImport(service, bytes);
      if (kind === "fake-indexeddb") {
        service.destroy();
        service = createAeroWebContentAuthoringService({ persistence: adapter() });
        await checkStoredPackage(service, await withoutAudio(bytes), noAudioHandle);
      }
      outputs.push({ kind, directPut, metadata: [1, 2], rejected: imported.rejected, reload: kind === "fake-indexeddb", noAudio: "PASS", duplicatePreservation: "PASS", distinctSidecarTransports: "PASS" });
    } finally { service.destroy(); }
  }
  console.log(JSON.stringify({ realPackageImport: "PASS", outputs, fixture: "real audio; synthetic charts/analysis; not physical acceptance" }));
}
