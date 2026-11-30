import { describe, expect, it } from 'vitest';

import { classifySpo2 } from './spo2';

describe('classifySpo2', () => {
  it('classifies ≥ 95 as normal', () => {
    expect(classifySpo2(99)?.category).toBe('normal');
    expect(classifySpo2(95)?.category).toBe('normal');
    expect(classifySpo2(95)?.severity).toBe('safe');
  });

  it('classifies 90-94 as mild hypoxemia', () => {
    expect(classifySpo2(94)?.category).toBe('mild');
    expect(classifySpo2(90)?.category).toBe('mild');
    expect(classifySpo2(92)?.severity).toBe('caution');
  });

  it('classifies < 90 as severe and a crisis', () => {
    const r = classifySpo2(85);
    expect(r?.category).toBe('severe');
    expect(r?.severity).toBe('crisis');
  });

  /**
   * The number itself and one below it. 85 alone left 86 to 89 unpinned: a
   * limit moved from 90 to 88 passed (found by breaking the rule on purpose,
   * Nov 2026).
   */
  it('changes exactly at 95 and at 90', () => {
    expect(classifySpo2(95)?.category).toBe('normal');
    expect(classifySpo2(94)?.category).toBe('mild');
    expect(classifySpo2(94)?.severity).toBe('caution');
    expect(classifySpo2(90)?.category).toBe('mild');
    expect(classifySpo2(90)?.severity).toBe('caution');
    expect(classifySpo2(89)?.category).toBe('severe');
    expect(classifySpo2(89)?.severity).toBe('crisis');
    expect(classifySpo2(100)?.category).toBe('normal');
    expect(classifySpo2(1)?.category).toBe('severe');
  });

  it('rejects implausible readings', () => {
    expect(classifySpo2(0)).toBeNull();
    expect(classifySpo2(-1)).toBeNull();
    expect(classifySpo2(101)).toBeNull();
    expect(classifySpo2(Number.NaN)).toBeNull();
  });
});
