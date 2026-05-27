export function createPromiseQueue() {
  let queue = Promise.resolve();

  return function enqueue(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };
}
