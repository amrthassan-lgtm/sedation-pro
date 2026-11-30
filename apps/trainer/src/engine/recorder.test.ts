import { describe, expect, it } from 'vitest';

import { cutLabels, played, pressureFell, pressureRange, readings, storyTime } from './recorder';
import type { CutRecord, Sample } from './types';

const sample = (t: number, sbp: number): Sample => ({ t, spo2: 98, hr: 70, sbp });

describe('the pressure a debrief draws', () => {
  it('has no range before anything was recorded', () => {
    expect(pressureRange([])).toBeNull();
    expect(pressureFell([])).toBe(false);
  });

  it('is the run’s own lowest and highest systolic, in whole numbers', () => {
    expect(pressureRange([sample(0, 121.6), sample(5, 64.2), sample(9, 88)])).toEqual({
      low: 64,
      high: 122,
    });
  });

  it('is drawn once it has fallen far from where the scene opened', () => {
    expect(pressureFell([sample(0, 120), sample(60, 112)])).toBe(false);
    expect(pressureFell([sample(0, 120), sample(60, 100)])).toBe(true);
  });

  it('is left out of a run where it only rose', () => {
    expect(pressureFell([sample(0, 102), sample(60, 137), sample(90, 124)])).toBe(false);
  });

  it('has nothing to draw where he had no pulse: those samples are no reading at all', () => {
    const noPulse = (t: number, sbp: number): Sample => ({ ...sample(t, sbp), pulseless: true });
    const run = [sample(0, 130), noPulse(6, 40), noPulse(60, 12), sample(120, 118)];
    expect(readings(run).map((s) => s.t)).toEqual([0, 120]);
    expect(pressureRange(run)).toEqual({ low: 118, high: 130 });
    expect(pressureFell(run)).toBe(false);
    // A run that opened with no pulse is measured from its first reading.
    expect(pressureFell([noPulse(0, 0), sample(30, 120), sample(60, 96)])).toBe(true);
    expect(pressureRange([noPulse(0, 0)])).toBeNull();
  });
});

describe('the time that was played', () => {
  /** Two rounds skipped and then the wait for the ambulance. */
  const cuts: CutRecord[] = [
    { at: 50, seconds: 90, title: 'Two minutes of CPR' },
    { at: 200, seconds: 85, title: 'Two minutes of CPR' },
    { at: 400, seconds: 120, title: 'EMS arrives' },
  ];

  it('is the story clock until the first wait is skipped', () => {
    expect(played(0, cuts)).toBe(0);
    expect(played(50, cuts)).toBe(50);
    expect(played(30, [])).toBe(30);
  });

  it('has every skipped wait taken out of what came after it', () => {
    // The story left off at 50 and resumed at 140.
    expect(played(140, cuts)).toBe(50);
    expect(played(200, cuts)).toBe(110);
    expect(played(285, cuts)).toBe(110);
    expect(played(520, cuts)).toBe(225);
  });

  it('places a squeeze that began before a skip and was let go after it before the skip', () => {
    // Let go at 140.3 after a hold of one second: it began 0.7 s of play before the skip.
    expect(played(140.3 - 1, cuts)).toBeCloseTo(49.3);
  });

  it('gives the story clock back from a moment of play', () => {
    for (const t of [0, 20, 50, 141, 200, 286, 399, 521, 600]) {
      expect(storyTime(played(t, cuts), cuts)).toBe(t);
    }
    // The instant of a skip is one moment of play with two clocks: it reads as the earlier.
    expect(storyTime(played(140, cuts), cuts)).toBe(50);
    expect(storyTime(75, [])).toBe(75);
  });

  it('names each kind of skip once, at its first, with how many there were', () => {
    expect(cutLabels(cuts)).toEqual([
      { at: 50, text: 'Two minutes of CPR ×2' },
      { at: 400, text: 'EMS arrives' },
    ]);
    expect(cutLabels(cuts.slice(1))).toEqual([
      { at: 200, text: 'Two minutes of CPR' },
      { at: 400, text: 'EMS arrives' },
    ]);
    expect(cutLabels([])).toEqual([]);
  });
});
