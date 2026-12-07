import { describe, expect, it } from 'vitest';
import { MODEL } from '../../src/config/model';

describe('骨架', () => {
  it('能跑 Vitest，并能 import src 里的代码', () => {
    expect(MODEL).toBe('claude-opus-5-5');
  });
});
