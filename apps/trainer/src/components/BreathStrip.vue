<script setup lang="ts">
import { computed } from 'vue';
import { findProtocol } from '@sedation-pro/clinical';

import { BREATH } from '@/engine/engine';
import { cutLabels, played, storyTime } from '@/engine/recorder';
import type { Breath, CutRecord } from '@/engine/types';
import { fmtClock } from '@/time';

/**
 * The breaths the player gave, as they gave them: one bar a squeeze, from
 * where it began to where it was let go, against marks set the page's gap
 * apart. A breath the engine found off the page's pace is an outline. Facts
 * only. What the rhythm should have been is the page's own line, printed
 * above it.
 *
 * The minute drawn is a minute of play, as the chart above it is time that
 * was played. A wait the story skipped is a line across the strip under its
 * card's own title, never a stretch drawn as if nobody had squeezed the bag
 * in it: in "Shockable" the first skip comes seconds after the first breath.
 */
const props = defineProps<{
  breaths: ReadonlyArray<Breath>;
  assistantBagging: ReadonlyArray<{ readonly from: number; readonly to: number }>;
  cuts: ReadonlyArray<CutRecord>;
}>();

/** Long enough to read a rhythm, short enough that a breath is still a bar and not a hair. */
const WINDOW_SEC = 60;
const W = 560;
const H = 58;
const PAD = 8;
const BAR_TOP = 12;
const BAR_H = 24;
/** A row under the strip for the title of a wait the story skipped. */
const LABEL_ROW = 13;

const PAGE_LINE =
  findProtocol('bvm')?.steps.find((s) => s.text.includes('just enough to see the chest rise'))
    ?.text ?? '';
/** The arrest page's line for the breaths of CPR, printed above a strip that has any. */
const CPR_LINE =
  findProtocol('vfib_vtach')?.steps.find((s) => s.text.startsWith('CPR on the CPR board'))?.text ??
  '';

/** A squeeze is recorded when the bag is let go: it began its own length before that. */
const began = (b: Breath): number => Math.max(0, b.t - b.held);
/** Story seconds where the first squeeze began: the left-hand end of the strip. */
const from = computed(() => {
  const first = props.breaths[0];
  return first ? began(first) : 0;
});
/** Seconds of play from there to a moment of the story. */
const since = (t: number): number => played(t, props.cuts) - played(from.value, props.cuts);
const x = (seconds: number): number => PAD + ((W - 2 * PAD) * seconds) / WINDOW_SEC;

const bars = computed(() =>
  props.breaths
    .filter((b) => since(began(b)) <= WINDOW_SEC)
    .map((b) => ({
      x: x(since(began(b))),
      width: Math.max(3, x(Math.min(b.held, WINDOW_SEC)) - PAD),
      off: b.onPace === false,
    })),
);

/** The waits the story skipped inside the minute drawn. */
const skips = computed(() =>
  props.cuts.filter((cut) => {
    const at = since(cut.at);
    return at >= 0 && at < WINDOW_SEC;
  }),
);
const skipLines = computed(() => skips.value.map((cut) => ({ at: cut.at, x: x(since(cut.at)) })));
/** Each kind of skip named once, under its first line, to the side that has the room. */
const skipLabels = computed(() =>
  cutLabels(skips.value).map((label, i) => {
    const at = x(since(label.at));
    const before = at > W * 0.6;
    return {
      at: label.at,
      text: label.text,
      x: at + (before ? -4 : 4),
      anchor: before ? 'end' : 'start',
      y: H - 2 + (i % 2) * LABEL_ROW,
    };
  }),
);
/** The clock labels move down a row for each row of titles above them. */
const height = computed(() => H + Math.min(2, skipLabels.value.length) * LABEL_ROW);
/** The story clock at the right-hand end: a minute of play on, and whatever was skipped in it. */
const until = computed(() => storyTime(played(from.value, props.cuts) + WINDOW_SEC, props.cuts));

/** A run saved before breaths were judged says nothing about their pace, so neither does the strip. */
const judged = computed(() => props.breaths.some((b) => typeof b.onPace === 'boolean'));
/** Some of these were given during CPR, where the pace is the arrest page's and not the bag's alone. */
const duringCpr = computed(() => props.breaths.some((b) => b.cycle !== undefined));

const marks = computed(() => {
  const out: number[] = [];
  for (let s = 0; s <= WINDOW_SEC; s += BREATH.everySec) out.push(x(s));
  return out;
});

/** Where the assistant had the bag inside the window drawn. */
const handed = computed(() =>
  props.assistantBagging
    .map((span) => ({
      from: Math.max(0, since(span.from)),
      to: Math.min(WINDOW_SEC, since(span.to)),
    }))
    .filter((span) => span.to > span.from)
    .map((span) => ({ x: x(span.from), width: x(span.to) - x(span.from) })),
);

const summary = computed(() => {
  const first = bars.value.length;
  const all = props.breaths.length;
  const minute = skips.value.length > 0 ? 'the first minute of play' : 'the first minute';
  const window = `${first} in ${minute}`;
  return all > first ? `${window} · ${all} in all` : window;
});
</script>

<template>
  <figure v-if="breaths.length > 0" class="strip">
    <figcaption class="strip-head">
      <span class="eyebrow">Breaths you gave</span>
      <span class="strip-sum">{{ summary }}</span>
    </figcaption>
    <p v-if="PAGE_LINE" class="strip-page"><span class="eyebrow">BVM page</span> {{ PAGE_LINE }}</p>
    <p v-if="duringCpr && CPR_LINE" class="strip-page strip-page--cpr">
      <span class="eyebrow">Cardiac arrest page</span> {{ CPR_LINE }}
    </p>
    <svg :viewBox="`0 0 ${W} ${height}`" role="img" :aria-label="`Breaths given: ${summary}`">
      <rect
        v-for="(span, i) in handed"
        :key="`h${i}`"
        class="handed"
        :x="span.x"
        :y="BAR_TOP - 4"
        :width="span.width"
        :height="BAR_H + 8"
        rx="3"
      />
      <line
        v-for="(mark, i) in marks"
        :key="`m${i}`"
        class="mark"
        :x1="mark"
        :x2="mark"
        :y1="BAR_TOP - 6"
        :y2="BAR_TOP + BAR_H + 6"
      />
      <rect
        v-for="(bar, i) in bars"
        :key="`b${i}`"
        class="bar"
        :class="{ 'is-off': bar.off }"
        :x="bar.x"
        :y="BAR_TOP"
        :width="bar.width"
        :height="BAR_H"
        rx="2"
      />
      <g class="cut">
        <line
          v-for="skip in skipLines"
          :key="`c${skip.at}`"
          :x1="skip.x"
          :x2="skip.x"
          :y1="2"
          :y2="BAR_TOP + BAR_H + 10"
        />
        <text
          v-for="label in skipLabels"
          :key="`l${label.at}`"
          :x="label.x"
          :y="label.y"
          :text-anchor="label.anchor"
        >
          {{ label.text }}
        </text>
      </g>
      <text class="axis" :x="PAD" :y="height - 2">{{ fmtClock(from) }}</text>
      <text class="axis" :x="W - PAD" :y="height - 2" text-anchor="end">
        {{ fmtClock(until) }}
      </text>
    </svg>
    <p class="strip-note">
      Dotted lines are {{ BREATH.everySec }} seconds apart. Each bar is one squeeze, as wide as it
      was held<template v-if="judged"
        >: solid when it was on pace, outlined when it was not</template
      >.<template v-if="duringCpr">
        During CPR a breath is on pace when it is one of a pause’s and held for the page’s
        second.</template
      ><template v-if="handed.length > 0"> Shaded: the assistant had the bag.</template>
    </p>
    <a class="strip-go" href="../quick-reference/bvm">Go to BVM ›</a>
  </figure>
</template>

<style scoped>
.strip {
  margin: var(--sp-2) 0 0;
  padding: var(--sp-3) var(--sp-4) var(--sp-1);
  border-radius: var(--r-lg);
  background: var(--color-card-bg);
}
.strip-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sp-1) var(--sp-3);
}
.strip-sum {
  font-size: var(--type-footnote);
  color: var(--color-text-secondary);
}
.strip-page {
  margin: var(--sp-1) 0 var(--sp-2);
  font-size: var(--type-footnote);
  color: var(--color-text-secondary);
}
.strip-page--cpr {
  margin-top: calc(-1 * var(--sp-1));
}
svg {
  display: block;
  width: 100%;
  max-width: 560px;
  height: auto;
}
.mark {
  stroke: var(--color-text-tertiary);
  stroke-width: 1;
  stroke-dasharray: 2 3;
}
.bar {
  fill: var(--color-text-primary);
}
/*
 * Off pace is a quieter bar, not a red one: red is the room's, for an
 * emergency. Hollow on the card's own colour, so it is not taken for the
 * shading that marks the assistant's turn.
 */
.bar.is-off {
  fill: var(--color-card-bg);
  stroke: var(--color-text-secondary);
  stroke-width: 1.5;
}
.handed {
  fill: var(--color-surface-overlay);
}
/* A wait the story skipped: the chart's own line and colour for it. */
.cut line {
  stroke: var(--train);
  stroke-width: 1.2;
  stroke-dasharray: 2 4;
}
.cut text {
  fill: var(--train);
  font-size: 11px;
  font-family: var(--font-mono);
}
.axis {
  fill: var(--color-text-tertiary);
  font-size: 11px;
  font-family: var(--font-mono);
}
.strip-note {
  margin: var(--sp-1) 0 0;
  font-size: var(--type-caption);
  color: var(--color-text-tertiary);
}
.strip-go {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--color-accent);
  font-size: var(--type-footnote);
}
</style>
