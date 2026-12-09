// @ts-check

import { sha256Hex as sharedSha256Hex } from "@aerobeat/web-hash";

// Existing deepFreeze establishes ownership for package trees returned by this
// module's callers. Remember only fully frozen data trees, never shallow freezes.
const frozenDataTrees = new WeakSet();

/**
 * Deterministically serialize JSON-compatible data with lexically sorted object keys.
 * Undefined, functions, symbols, accessors, cycles and non-finite numbers are rejected.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
  const steps = canonicalJsonSteps(value);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * @param {unknown} value
 * @param {Set<object>} [seen]
 * @returns {Generator<void, string, unknown>}
 * @internal Same serializer; the public wrapper always drains immediately.
 */
export function* canonicalJsonSteps(value, seen = new Set()) {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Canonical JSON rejects non-finite numbers");
    }
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) throw new TypeError("Canonical JSON accepts ordinary arrays only");
    if (seen.has(value)) throw new TypeError("Canonical JSON rejects cycles");
    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.some((key) => typeof key !== "string" || (key !== "length" && (!/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= value.length)))) throw new TypeError("Canonical JSON rejects extended arrays");
    seen.add(value);
    const parts = [];
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor?.enumerable || !("value" in descriptor) || descriptor.value === undefined) throw new TypeError("Canonical JSON rejects sparse arrays, accessors and undefined values");
      yield;
      parts.push(yield* canonicalJsonSteps(descriptor.value, seen));
    }
    seen.delete(value);
    return `[${parts.join(",")}]`;
  }
  if (!isPlainRecord(value)) {
    throw new TypeError("Canonical JSON accepts plain data records only");
  }
  if (seen.has(value)) throw new TypeError("Canonical JSON rejects cycles");
  seen.add(value);
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string")) {
    throw new TypeError("Canonical JSON rejects symbol keys");
  }
  const stringKeys = /** @type {string[]} */ (keys);
  stringKeys.sort();
  const parts = [];
  for (const key of stringKeys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !("value" in descriptor) || descriptor.value === undefined) {
      throw new TypeError("Canonical JSON rejects accessors and undefined values");
    }
    yield;
    parts.push(`${JSON.stringify(key)}:${yield* canonicalJsonSteps(descriptor.value, seen)}`);
  }
  seen.delete(value);
  return `{${parts.join(",")}}`;
}

/**
 * Capture caller-owned canonical data before the first asynchronous checkpoint.
 * Descriptor reads never invoke accessors. Fully frozen, validated subtrees can
 * be shared; mutable subtrees get private copies. This snapshot is synchronous:
 * yielding while reading mutable input would not preserve call-time ownership.
 * @param {unknown} value
 * @param {Set<object>} [seen]
 * @returns {unknown}
 * @internal
 */
export function snapshotCanonicalData(value, seen = new Set()) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Canonical JSON rejects non-finite numbers');
    return Object.is(value, -0) ? 0 : value;
  }
  const array = Array.isArray(value);
  if (array ? Object.getPrototypeOf(value) !== Array.prototype : !isPlainRecord(value)) throw new TypeError('Canonical JSON accepts plain data records and ordinary arrays only');
  const object = /** @type {object} */ (value);
  if (frozenDataTrees.has(object)) return value;
  if (seen.has(object)) throw new TypeError('Canonical JSON rejects cycles');
  seen.add(object);
  const keys = Reflect.ownKeys(object), length = array ? value.length : 0;
  if (keys.some(key => typeof key !== 'string' || (array && key !== 'length' && (!/^(0|[1-9][0-9]*)$/u.test(key) || Number(key) >= length)))) throw new TypeError('Canonical JSON rejects symbol keys and extended arrays');
  if (array && keys.length !== length + 1) throw new TypeError('Canonical JSON rejects sparse arrays');
  let copy = Object.isFrozen(object) ? null : (array ? new Array(length) : Object.create(null));
  const entries = /** @type {string[]} */ (keys);
  for (let index=0;index<entries.length;index++) {
    const key=entries[index];if(array && key==='length')continue;
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (!descriptor?.enumerable || !('value' in descriptor) || descriptor.value === undefined) throw new TypeError('Canonical JSON rejects sparse arrays, accessors and undefined values');
    const child = snapshotCanonicalData(descriptor.value, seen);
    if (!copy && child !== descriptor.value) {
      copy=array?new Array(length):Object.create(null);
      for(let prior=0;prior<index;prior++) {
        const priorKey=entries[prior];if(array&&priorKey==='length')continue;
        Object.defineProperty(copy,priorKey,{value:Object.getOwnPropertyDescriptor(object,priorKey)?.value,enumerable:true,writable:true,configurable:true});
      }
    }
    if(copy)Object.defineProperty(copy, key, { value: child, enumerable: true, writable: true, configurable: true });
  }
  seen.delete(object);
  return copy ? Object.freeze(copy) : value;
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isPlainRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * @param {string | Uint8Array} value
 * @returns {Promise<string>}
 */
export async function sha256Hex(value) {
  return sharedSha256Hex(value);
}

/**
 * @param {string | Uint8Array} value
 * @returns {Promise<string>}
 */
export async function prefixedSha256(value) {
  return `sha256:${await sha256Hex(value)}`;
}

/**
 * @param {unknown} value
 * @returns {unknown}
 */
export function cloneData(value) {
  return globalThis.structuredClone ? structuredClone(value) : JSON.parse(JSON.stringify(value));
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepFreeze(value) {
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return value;
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    let dataTree = Array.isArray(value) || isPlainRecord(value);
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (descriptor && "value" in descriptor) {
        const child=deepFreeze(descriptor.value);
        if(child!==null && typeof child==='object' && !frozenDataTrees.has(child)) dataTree=false;
      } else dataTree=false;
    }
    if(dataTree)frozenDataTrees.add(value);
  }
  return value;
}
