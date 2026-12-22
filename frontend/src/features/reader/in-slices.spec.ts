import { test, expect } from '@playwright/test';
import { inSlices } from './in-slices';

/** A clock that moves 10ms for every piece of work, and a queue standing in for the browser's. */
function harness(count: number, needed: number) {
  let time = 0;
  const queue: (() => void)[] = [];
  const published: number[] = [];
  let done = 0;
  const stop = inSlices({
    count,
    needed,
    sliceMs: 30,
    now: () => time,
    later: (fn) => queue.push(fn),
    step: () => {
      time += 10;
      done += 1;
    },
    publish: () => published.push(done),
  });
  return { queue, published, stop, done: () => done };
}

test('a short job is finished at once, as before', () => {
  const h = harness(2, 0);
  expect(h.published).toEqual([2]);
  expect(h.queue).toHaveLength(0);
});

test('a long job shows what the reader needs first, then the whole', () => {
  const h = harness(12, 4);
  expect(h.published).toEqual([]);
  while (h.queue.length) h.queue.shift()!();
  expect(h.published).toEqual([6, 12]);
});

test('stopping leaves the rest undone', () => {
  const h = harness(12, 0);
  h.stop();
  while (h.queue.length) h.queue.shift()!();
  expect(h.done()).toBe(3);
});
