// A long job done in short turns, so the page stays alive while a very long book is laid out.

interface Job {
  count: number;
  /** The piece the reader is waiting for: the first result is published once it is done. */
  needed: number;
  step: (i: number) => void;
  /** Called with the job part done (once) and when it is finished. */
  publish: (done: number) => void;
  sliceMs?: number;
  now?: () => number;
  later?: (fn: () => void) => void;
}

// Not setTimeout: a background tab runs those once a second.
function nextTurn(fn: () => void): void {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    fn();
  };
  channel.port2.postMessage(null);
}

/** Runs the job; the first turn runs straight away. Returns a way to stop it. */
export function inSlices({ count, needed, step, publish, sliceMs = 40, now = () => performance.now(), later = nextTurn }: Job): () => void {
  let next = 0;
  let shown = false;
  let stopped = false;
  function turn() {
    if (stopped) return;
    const until = now() + sliceMs;
    while (next < count && now() < until) step(next++);
    if (next >= count) return publish(next);
    if (!shown && next > needed) {
      shown = true;
      publish(next);
    }
    later(turn);
  }
  turn();
  return () => {
    stopped = true;
  };
}
