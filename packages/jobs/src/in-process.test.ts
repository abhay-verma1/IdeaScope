import { describe, expect, it, vi } from 'vitest';
import { startInProcessQueue } from './in-process';

/** A fake queue table: ids waiting, in order. */
function fakeQueue(ids: number[]) {
  const waiting = [...ids];
  return { waiting, claimNext: () => Promise.resolve(waiting.shift() ?? null) };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

describe('startInProcessQueue', () => {
  it('requeues interrupted work at startup, then runs queued analyses one at a time in order', async () => {
    const q = fakeQueue([1, 2, 3]);
    const order: number[] = [];
    let running = 0;
    let maxRunning = 0;
    const run = vi.fn(async (id: number) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await settle();
      order.push(id);
      running--;
    });
    const requeueInterrupted = vi.fn(() => Promise.resolve(1));
    const log = vi.fn();
    const queue = startInProcessQueue({
      claimNext: q.claimNext,
      run,
      requeueInterrupted,
      log,
      pollMs: 60_000,
    });
    await vi.waitFor(() => expect(order).toEqual([1, 2, 3]));
    expect(maxRunning).toBe(1);
    expect(requeueInterrupted).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith('requeued 1 interrupted analyses');
    expect(run).toHaveBeenCalledWith(1, { finalAttempt: true });
    await queue.stop();
  });

  it('a failed analysis is logged and the queue moves on', async () => {
    const q = fakeQueue([1, 2]);
    const done: number[] = [];
    const log = vi.fn();
    const queue = startInProcessQueue({
      claimNext: q.claimNext,
      run: (id) => (id === 1 ? Promise.reject(new Error('boom')) : Promise.resolve(done.push(id))),
      requeueInterrupted: () => Promise.resolve(0),
      log,
      pollMs: 60_000,
    });
    await vi.waitFor(() => expect(done).toEqual([2]));
    expect(log).toHaveBeenCalledWith('analysis 1 failed: boom');
    await queue.stop();
  });

  it('kick picks up work queued later; stop waits for the running analysis', async () => {
    const q = fakeQueue([]);
    const done: number[] = [];
    let started = false;
    const queue = startInProcessQueue({
      claimNext: q.claimNext,
      run: async (id) => {
        started = true;
        await settle();
        done.push(id);
      },
      requeueInterrupted: () => Promise.resolve(0),
      log: () => {},
      pollMs: 60_000,
    });
    await settle();
    q.waiting.push(7);
    queue.kick();
    await vi.waitFor(() => expect(started).toBe(true));
    await queue.stop(); // must not return until analysis 7 has finished
    expect(done).toEqual([7]);
  });

  it('a database error while claiming is logged, not thrown', async () => {
    const log = vi.fn();
    const queue = startInProcessQueue({
      claimNext: () => Promise.reject(new Error('db down')),
      run: () => Promise.resolve(),
      requeueInterrupted: () => Promise.resolve(0),
      log,
      pollMs: 60_000,
    });
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('analysis queue error: db down'));
    await queue.stop();
  });
});
