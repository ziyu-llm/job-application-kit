import { describe, expect, it } from 'vitest';
import { pickShown, shownFrames } from './shown-frames';

const told = (mine: string[], kids: Record<string, boolean> = {}) => ({ mine, kids });

describe('嵌在网页里的小框架：用户看不见的不读也不填', () => {
  it('上一层量过、看得见的才算', () => {
    const reports = new Map([[0, told([], { a: true, b: false })], [3, told(['a'])], [5, told(['b'])]]);
    expect(pickShown([0, 3, 5], reports)).toEqual([0, 3]);
  });
  it('套了两层：外面那层藏着，里面的也不算', () => {
    const reports = new Map([[0, told([], { a: false, c: true })], [3, told(['a'], { b: true })], [4, told(['b'])], [6, told(['c'], { d: true })], [7, told(['d'])]]);
    expect(pickShown([0, 3, 4, 6, 7], reports)).toEqual([0, 6, 7]);
  });
  it('没拿到口令、拿到别人没记过的口令、拿到两个不一样的口令，都不算', () => {
    const reports = new Map([[0, told([], { a: true, b: true })], [2, told([])], [3, told(['x'])], [4, told(['a', 'b'])], [5, null]]);
    expect(pickShown([0, 2, 3, 4, 5], reports)).toEqual([0]);
  });
  it('自己给自己记的口令不算', () => {
    expect(pickShown([0, 3], new Map([[0, told([])], [3, told(['a'], { a: true })]]))).toEqual([0]);
  });
  it('只有最外层时不用量；有小框架时等各层都报上来', async () => {
    let runs = 0; const none = async () => { runs++; return []; };
    expect(await shownFrames(none, [0])).toEqual([0]); expect(runs).toBe(0);
    // 第一次问还没拿到口令，第二次拿到了
    let asked = 0;
    const run = (async (func: { name: string }) => func.name !== 'told' ? [] : ++asked < 2 ? [{ frameId: 0, result: told([], { a: true }) }, { frameId: 2, result: told([]) }] : [{ frameId: 0, result: told([], { a: true }) }, { frameId: 2, result: told(['a']) }]) as never;
    expect(await shownFrames(run, [0, 2], async () => {})).toEqual([0, 2]); expect(asked).toBe(2);
  });
});
