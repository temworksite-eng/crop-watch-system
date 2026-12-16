import { Worker } from 'node:worker_threads';

// Lazy initialization keeps the worker off the boot path, including when the flag is off.
let worker, sequence = 0;
const pending = new Map();
export function describeImage(bytes) {
  if (!worker) {
    const active = new Worker(new URL('./embedding-worker.js',import.meta.url), {execArgv:[]});
    worker = active;
    active.on('message', ({key,result}) => {
      pending.get(key)?.(result);
      if (!pending.size) active.unref();
    });
    function stop() {
      if (worker !== active) return;
      worker = undefined;
      for (const done of pending.values()) done(null);
    }
    active.on('error',stop);
    active.on('exit',stop);
  }
  worker.ref();
  const key = ++sequence;
  return new Promise(resolve => {
    const timeout = setTimeout(() => { void worker?.terminate(); }, 8000);
    pending.set(key, result => {
      clearTimeout(timeout);
      pending.delete(key);
      resolve(result);
    });
    worker.postMessage({key,bytes});
  });
}
