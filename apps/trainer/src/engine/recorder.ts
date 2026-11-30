import type { CutRecord, Sample } from './types';

/**
 * How far the pressure has to fall from where the scene opened before the
 * debrief draws it. A display threshold, not a clinical one: a line under
 * every chart would be noise in the drills where the pressure never comes
 * into it, and a pressure that only rose with the struggle is one of those.
 */
const WORTH_DRAWING_MMHG = 20;

export interface PressureRange {
  readonly low: number;
  readonly high: number;
}

/** The samples taken while he had a pulse: with none there is no saturation and no pressure to draw. */
export function readings(history: ReadonlyArray<Sample>): ReadonlyArray<Sample> {
  return history.filter((s) => s.pulseless !== true);
}

/**
 * The lowest and highest systolic pressure of a run, or null for a run with
 * no samples. A stretch with no pulse has no pressure to be the lowest.
 */
export function pressureRange(history: ReadonlyArray<Sample>): PressureRange | null {
  const read = readings(history);
  if (read.length === 0) return null;
  let low = Infinity;
  let high = -Infinity;
  for (const s of read) {
    low = Math.min(low, s.sbp);
    high = Math.max(high, s.sbp);
  }
  return { low: Math.round(low), high: Math.round(high) };
}

export function pressureFell(history: ReadonlyArray<Sample>): boolean {
  const range = pressureRange(history);
  const opened = readings(history)[0]?.sbp;
  return range !== null && opened !== undefined && opened - range.low >= WORTH_DRAWING_MMHG;
}

/**
 * Story seconds with the skipped waits taken out: the time that was played.
 * Both figures of the debrief are drawn on it, so a wait the story skipped is
 * never drawn as time in which nothing was done.
 */
export function played(t: number, cuts: ReadonlyArray<CutRecord>): number {
  return cuts.reduce((acc, cut) => (t > cut.at ? acc - cut.seconds : acc), t);
}

/** The story clock at a moment of play: the waits skipped before it put back. */
export function storyTime(playedSec: number, cuts: ReadonlyArray<CutRecord>): number {
  return cuts.reduce(
    (acc, cut) => (played(cut.at, cuts) < playedSec ? acc + cut.seconds : acc),
    playedSec,
  );
}

export interface CutLabel {
  /** Story seconds of the first cut of its kind. */
  readonly at: number;
  readonly text: string;
}

/**
 * One label for each kind of cut, at the first of them, with how many there
 * were when it came more than once: the same card several rounds running
 * would otherwise be written over itself along the foot of a figure.
 */
export function cutLabels(cuts: ReadonlyArray<CutRecord>): ReadonlyArray<CutLabel> {
  const out: Array<{ at: number; title: string; times: number }> = [];
  for (const cut of cuts) {
    const seen = out.find((label) => label.title === cut.title);
    if (seen) seen.times += 1;
    else out.push({ at: cut.at, title: cut.title, times: 1 });
  }
  return out.map((label) => ({
    at: label.at,
    text: label.times > 1 ? `${label.title} ×${label.times}` : label.title,
  }));
}
