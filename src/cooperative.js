// @ts-check

/** @typedef {{signal?: AbortSignal, beforeContentWork?: (signal?: AbortSignal) => void | Promise<void>}} CooperativeOptions */

/** @param {CooperativeOptions} [options] */
export async function contentCheckpoint(options = {}) {
  const check = () => { if (options.signal?.aborted) throw Object.assign(new Error('Content operation was cancelled'), { name: 'AbortError', code: 'operation_aborted' }); };
  check();
  await options.beforeContentWork?.(options.signal);
  check();
}

/** @template T @param {Generator<void | true, T, unknown>} steps @param {CooperativeOptions} [options] @returns {Promise<T>} */
export async function runCooperatively(steps, options = {}) {
  try {
    await contentCheckpoint(options);
    let resumedAt = performance.now(), step = steps.next();
    while (!step.done) {
      if (options.signal?.aborted) await contentCheckpoint(options);
      if (step.value === true || performance.now() - resumedAt >= 8) {
        await new Promise((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(undefined); };
          channel.port2.postMessage(null);
        });
        await contentCheckpoint(options);
        resumedAt = performance.now();
      }
      step = steps.next();
    }
    return step.value;
  } finally { steps.return?.(/** @type {T} */ (undefined)); }
}
