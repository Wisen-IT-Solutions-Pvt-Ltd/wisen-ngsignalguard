// @vitest-environment node
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { snapshot } from 'wisen-ngsignalguard';
import { guarded } from '../helpers';

setFlagsFromString('--expose_gc');
const gc = runInNewContext('gc') as () => void;

async function collected(ref: WeakRef<object>): Promise<boolean> {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 5));
    gc();
    if (!ref.deref()) return true;
  }
  return false;
}

describe('memory', () => {
  it('does not keep previous states alive, even with shared structure and diagnostics', async () => {
    const { state, seen } = guarded<{ big?: number[]; shared: { n: number } }>({ big: new Array<number>(1000).fill(1), shared: { n: 1 } });
    const ref = (() => {
      const old = state();
      old.big!.push(1);
      old.shared.n = 2;
      return new WeakRef(old);
    })();
    // `shared` was reached through the old state and survives in the new one.
    state.update((c) => ({ shared: c.shared }));
    expect(await collected(ref)).toBe(true);
    expect(state().shared.n).toBe(2);
    expect(seen).toHaveLength(2);
  });

  it('does not keep signals or values alive after they are dropped', async () => {
    const ref = (() => {
      const { state } = guarded({ a: { b: 1 } });
      state().a.b = 2;
      return new WeakRef(state());
    })();
    expect(await collected(ref)).toBe(true);
    expect(snapshot({ a: 1 })).toEqual({ a: 1 });
  });
});
