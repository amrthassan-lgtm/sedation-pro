import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { findProtocol } from '@sedation-pro/clinical';

import { BREATH, gapOnPace, holdOnPace } from '@/engine/engine';
import type { Breath, CutRecord } from '@/engine/types';

import BreathStrip from './BreathStrip.vue';

/** Squeezes let go `gap` seconds apart, each held for `held`, judged as the engine judges them. */
const every = (gap: number, times: number, from = 10, held = BREATH.overSec): Breath[] =>
  Array.from({ length: times }, (_, i) => {
    const since = i === 0 ? null : gap;
    return {
      t: from + i * gap,
      held,
      gap: since,
      onPace: gapOnPace(since) && holdOnPace(held),
      towardHandOver: null,
    };
  });

const strip = (
  breaths: ReadonlyArray<Breath>,
  assistantBagging: Array<{ from: number; to: number }> = [],
  cuts: ReadonlyArray<CutRecord> = [],
) => mount(BreathStrip, { props: { breaths, assistantBagging, cuts } });

describe('the breaths a debrief draws', () => {
  it('draws nothing for a run where the player never squeezed the bag', () => {
    expect(strip([]).find('.strip').exists()).toBe(false);
  });

  it('draws one bar a squeeze for the first minute, and counts them', () => {
    const drawn = strip(every(BREATH.everySec, 15));
    expect(drawn.findAll('.bar')).toHaveLength(11);
    expect(drawn.text()).toContain('11 in the first minute · 15 in all');
  });

  it('marks the gap the BVM page writes and prints its line, with no advice of its own', () => {
    const drawn = strip(every(3, 4));
    const line = findProtocol('bvm')!.steps.find((s) =>
      s.text.includes('just enough to see the chest rise'),
    )!.text;
    expect(drawn.text()).toContain(line);
    expect(drawn.text()).toContain(`Dotted lines are ${BREATH.everySec} seconds apart`);
    expect(drawn.findAll('.mark')).toHaveLength(60 / BREATH.everySec + 1);
    expect(drawn.text()).not.toMatch(/should|too fast|too slow|try/i);
  });

  it('draws each bar from where the squeeze began to where it was let go', () => {
    const [first, second] = strip(every(BREATH.everySec, 2)).findAll('.bar');
    const left = (bar: typeof first): number => Number(bar!.attributes('x'));
    const width = (bar: typeof first): number => Number(bar!.attributes('width'));
    // One page's gap apart is one dotted line apart, and a bar is as wide as its hold.
    const marks = strip(every(BREATH.everySec, 2))
      .findAll('.mark')
      .map((m) => Number(m.attributes('x1')));
    expect(left(first)).toBeCloseTo(marks[0]!);
    expect(left(second)).toBeCloseTo(marks[1]!);
    expect(width(first)).toBeCloseTo(((marks[1]! - marks[0]!) * BREATH.overSec) / BREATH.everySec);

    // A long hold let go late began on time: its bar starts on the line.
    const long: Breath[] = [
      ...every(BREATH.everySec, 1),
      {
        t: 10 + BREATH.everySec + 2,
        held: 3,
        gap: BREATH.everySec,
        onPace: false,
        towardHandOver: null,
      },
    ];
    expect(left(strip(long).findAll('.bar')[1])).toBeCloseTo(marks[1]!, 0);
  });

  it('draws a breath that was off pace as an outline, and says which is which', () => {
    const drawn = strip([...every(BREATH.everySec, 4), ...every(2, 3, 40)]);
    expect(drawn.findAll('.bar')).toHaveLength(7);
    // The first of the fast three came a long way after the fourth, the next two too soon.
    expect(drawn.findAll('.bar.is-off')).toHaveLength(2);
    expect(drawn.find('.strip-note').text()).toContain(
      'Each bar is one squeeze, as wide as it was held: solid when it was on pace, outlined when it was not.',
    );
    expect(drawn.text()).not.toMatch(/should|too fast|too slow|try/i);
  });

  it('a run with every breath on pace has no outlines', () => {
    expect(strip(every(BREATH.everySec, 6)).findAll('.bar.is-off')).toHaveLength(0);
  });

  it('a run saved before breaths were judged is drawn as it was, with nothing said about pace', () => {
    const old = [10, 13, 16].map((t) => ({ t, held: 1 })) as unknown as Breath[];
    const drawn = strip(old);
    expect(drawn.findAll('.bar')).toHaveLength(3);
    expect(drawn.findAll('.bar.is-off')).toHaveLength(0);
    expect(drawn.text()).toContain('Each bar is one squeeze, as wide as it was held.');
    expect(drawn.text()).not.toContain('on pace');
  });

  it('shades the stretch the assistant had the bag', () => {
    const drawn = strip(every(6, 3), [{ from: 30, to: 50 }]);
    expect(drawn.findAll('.handed')).toHaveLength(1);
    expect(drawn.text()).toContain('the assistant had the bag');
  });

  it('breaths given during CPR are drawn under the arrest page’s own line as well', () => {
    const cprLine = findProtocol('vfib_vtach')!.steps.find((s) =>
      s.text.startsWith('CPR on the CPR board'),
    )!.text;
    // Two pauses, two breaths in each; then one squeezed while she was compressing.
    const pair = (from: number): Breath[] =>
      [0, 2].map((after) => ({
        t: from + after,
        held: BREATH.overSec,
        gap: after === 0 ? null : 2,
        onPace: true,
        towardHandOver: null,
        cycle: 'pause' as const,
      }));
    const stray: Breath = {
      t: 50,
      held: BREATH.overSec,
      gap: 8,
      onPace: false,
      towardHandOver: null,
      cycle: 'compressions',
    };
    const drawn = strip([...pair(20), ...pair(40), stray]);
    expect(drawn.findAll('.bar')).toHaveLength(5);
    expect(drawn.findAll('.bar.is-off')).toHaveLength(1);
    expect(drawn.find('.strip-page--cpr').text()).toBe(`Cardiac arrest page ${cprLine}`);
    expect(drawn.find('.strip-note').text()).toContain(
      'During CPR a breath is on pace when it is one of a pause’s and held for the page’s second.',
    );
    expect(drawn.text()).not.toMatch(/should|too fast|too slow|try/i);
  });

  it('a run with no CPR prints the BVM page’s line alone', () => {
    const drawn = strip(every(BREATH.everySec, 4));
    expect(drawn.find('.strip-page--cpr').exists()).toBe(false);
    expect(drawn.find('.strip-note').text()).not.toContain('During CPR');
  });
});

/**
 * Found Nov 2026: "Shockable" skips the rest of a round seconds after the
 * first pause, and the strip drew that skipped wait as most of a minute in
 * which nobody squeezed the bag.
 */
describe('a wait the story skipped inside the minute drawn', () => {
  /** The two breaths of a pause, the first let go at `from`. */
  const pause = (from: number): Breath[] =>
    [0, 2].map((after) => ({
      t: from + after,
      held: BREATH.overSec,
      gap: after === 0 ? null : 2,
      onPace: true,
      towardHandOver: null,
      cycle: 'pause' as const,
    }));
  /** The rest of a round, skipped twenty seconds of play after the first squeeze began at 0:10. */
  const ROUND: CutRecord = { at: 30, seconds: 90, title: 'Two minutes of CPR' };
  /** A pause before the skip and one eighteen seconds of play after the first: 1:58 on the clock. */
  const eitherSide = [...pause(11), ...pause(11 + 18 + ROUND.seconds)];

  const lefts = (drawn: ReturnType<typeof strip>, selector: string, attribute: string): number[] =>
    drawn.findAll(selector).map((el) => Number(el.attributes(attribute)));

  it('is not drawn as time: a breath after it stands its seconds of play from one before it', () => {
    const drawn = strip(eitherSide, [], [ROUND]);
    const marks = lefts(drawn, '.mark', 'x1');
    const bars = lefts(drawn, '.bar', 'x');
    expect(bars).toHaveLength(4);
    expect(bars[0]).toBeCloseTo(marks[0]!);
    // Eighteen seconds of play is three of the page's gaps along.
    expect(bars[2]).toBeCloseTo(marks[3]!);
    expect(drawn.text()).toContain('4 in the first minute of play');
    // Drawn on the story clock, the second pause is past the end of the minute.
    expect(strip(eitherSide).findAll('.bar')).toHaveLength(2);
  });

  it('is a line across the strip, named by its card’s own title', () => {
    const drawn = strip(eitherSide, [], [ROUND]);
    const marks = lefts(drawn, '.mark', 'x1');
    const second = (marks[1]! - marks[0]!) / BREATH.everySec;
    expect(drawn.findAll('.cut line')).toHaveLength(1);
    expect(lefts(drawn, '.cut line', 'x1')[0]).toBeCloseTo(marks[0]! + 20 * second);
    expect(drawn.findAll('.cut text').map((t) => t.text())).toEqual(['Two minutes of CPR']);
    expect(drawn.text()).not.toMatch(/should|too fast|too slow|try/i);
  });

  it('ends on the story clock a minute of play on, with what was skipped in it', () => {
    const drawn = strip(eitherSide, [], [ROUND]);
    expect(drawn.findAll('.axis').map((a) => a.text())).toEqual(['0:10', '2:40']);
    // A row for the title, and the clocks a row lower.
    expect(drawn.find('svg').attributes('viewBox')).toBe('0 0 560 71');
  });

  it('names the same card once when it comes twice in the minute', () => {
    const again: CutRecord = { at: 150, seconds: 90, title: 'Two minutes of CPR' };
    const drawn = strip(eitherSide, [], [ROUND, again]);
    expect(drawn.findAll('.cut line')).toHaveLength(2);
    expect(drawn.findAll('.cut text').map((t) => t.text())).toEqual(['Two minutes of CPR ×2']);
    expect(drawn.findAll('.axis').map((a) => a.text())).toEqual(['0:10', '4:10']);
  });

  it('shades the assistant’s turn in seconds of play as well', () => {
    // The bag was handed over ten seconds of play in, and taken back fifty seconds of play in.
    const drawn = strip(pause(11), [{ from: 20, to: 150 }], [ROUND]);
    const marks = lefts(drawn, '.mark', 'x1');
    const second = (marks[1]! - marks[0]!) / BREATH.everySec;
    expect(lefts(drawn, '.handed', 'x')[0]).toBeCloseTo(marks[0]! + 10 * second);
    expect(lefts(drawn, '.handed', 'width')[0]).toBeCloseTo(40 * second);
  });

  it('leaves a strip with no skip in its minute as it was', () => {
    const later: CutRecord = { at: 300, seconds: 90, title: 'Two minutes of CPR' };
    const drawn = strip(every(BREATH.everySec, 15), [], [later]);
    expect(drawn.find('.cut line').exists()).toBe(false);
    expect(drawn.find('.cut text').exists()).toBe(false);
    expect(drawn.text()).toContain('11 in the first minute · 15 in all');
    expect(drawn.find('svg').attributes('viewBox')).toBe('0 0 560 58');
    expect(drawn.findAll('.axis').map((a) => a.text())).toEqual(['0:09', '1:09']);
  });

  it('is not moved by a skip that came before the first breath', () => {
    const earlier: CutRecord = { at: 5, seconds: 90, title: 'Two minutes of CPR' };
    const drawn = strip(every(BREATH.everySec, 15, 110), [], [earlier]);
    expect(drawn.findAll('.bar')).toHaveLength(11);
    expect(drawn.find('.cut line').exists()).toBe(false);
    expect(drawn.text()).toContain('11 in the first minute · 15 in all');
    expect(drawn.findAll('.axis').map((a) => a.text())).toEqual(['1:49', '2:49']);
  });
});
