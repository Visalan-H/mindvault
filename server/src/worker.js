import { claimAttempt, processAttempt } from './processing.js';

export function createWorker(deps, { pollIntervalMs = 2000 } = {}) {
  let running = false;
  let timer = null;
  let loop = null;
  let wake = null;

  function sleep(ms) {
    return new Promise((resolve) => {
      wake = resolve;
      timer = setTimeout(resolve, ms);
    });
  }

  async function run() {
    while (running) {
      let attempt = null;
      try {
        attempt = await claimAttempt(deps.db);
        if (attempt) await processAttempt(deps, attempt);
      } catch (err) {
        console.error('Worker error', err);
      }
      if (!attempt && running) await sleep(pollIntervalMs);
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      loop = run();
    },
    // Waits for the in-flight attempt to finish.
    async stop() {
      running = false;
      clearTimeout(timer);
      wake?.();
      await loop;
      loop = null;
    },
  };
}
