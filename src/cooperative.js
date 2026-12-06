// @ts-check

/** @template T @param {Generator<void | true, T, unknown>} steps @returns {Promise<T>} */
export async function runCooperatively(steps) {
  let resumedAt = performance.now(), step = steps.next();
  while (!step.done) {
    if (step.value === true || performance.now() - resumedAt >= 8) {
      await new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(undefined); };
        channel.port2.postMessage(null);
      });
      resumedAt = performance.now();
    }
    step = steps.next();
  }
  return step.value;
}
