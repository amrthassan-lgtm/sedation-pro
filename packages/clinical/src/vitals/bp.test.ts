import { describe, expect, it } from 'vitest';

import { classifyBp } from './bp';

describe('classifyBp', () => {
  it('classifies normal BP (< 120 / < 80)', () => {
    const r = classifyBp(115, 75);
    expect(r?.category).toBe('normal');
    expect(r?.severity).toBe('safe');
  });

  it('classifies elevated (120-129 / < 80)', () => {
    expect(classifyBp(125, 78)?.category).toBe('elevated');
  });

  it('classifies stage 1 hypertension (130-139 or 80-89)', () => {
    expect(classifyBp(135, 78)?.category).toBe('stage-1');
    expect(classifyBp(118, 85)?.category).toBe('stage-1');
  });

  it('classifies stage 2 hypertension (≥ 140 or ≥ 90)', () => {
    const r = classifyBp(150, 88);
    expect(r?.category).toBe('stage-2');
    expect(r?.severity).toBe('caution');
  });

  it('upgrades stage 2 severity to limit when SBP > 159 or DBP > 99', () => {
    expect(classifyBp(160, 88)?.severity).toBe('limit');
    expect(classifyBp(145, 100)?.severity).toBe('limit');
  });

  it('classifies hypertensive crisis at 180/120 and above', () => {
    expect(classifyBp(185, 110)?.category).toBe('crisis');
    expect(classifyBp(160, 125)?.category).toBe('crisis');
    expect(classifyBp(185, 110)?.severity).toBe('crisis');
  });

  it('returns null for missing or invalid readings', () => {
    expect(classifyBp(0, 80)).toBeNull();
    expect(classifyBp(120, 0)).toBeNull();
    expect(classifyBp(Number.NaN, 80)).toBeNull();
  });

  /**
   * Every line of the AHA table at the number itself and one below it. The
   * cases above sit inside each band, so a threshold moved by a few points
   * (180 to 185, found by breaking the rule on purpose, Nov 2026) passed.
   */
  it('changes category exactly on each AHA threshold, by either number', () => {
    const category = (sbp: number, dbp: number) => classifyBp(sbp, dbp)?.category;

    expect(category(119, 79)).toBe('normal');
    expect(category(120, 79)).toBe('elevated');
    expect(category(129, 79)).toBe('elevated');
    expect(category(130, 79)).toBe('stage-1');
    expect(category(119, 80)).toBe('stage-1');
    expect(category(139, 89)).toBe('stage-1');
    expect(category(140, 79)).toBe('stage-2');
    expect(category(119, 90)).toBe('stage-2');
    expect(category(179, 119)).toBe('stage-2');
    expect(category(180, 79)).toBe('crisis');
    expect(category(119, 120)).toBe('crisis');
  });

  it('changes severity exactly on each threshold as well', () => {
    const severity = (sbp: number, dbp: number) => classifyBp(sbp, dbp)?.severity;

    expect(severity(119, 79)).toBe('safe');
    expect(severity(120, 79)).toBe('caution');
    expect(severity(159, 99)).toBe('caution');
    expect(severity(160, 79)).toBe('limit');
    expect(severity(140, 100)).toBe('limit');
    expect(severity(179, 119)).toBe('limit');
    expect(severity(180, 79)).toBe('crisis');
    expect(severity(119, 120)).toBe('crisis');
  });
});
