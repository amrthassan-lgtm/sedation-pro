import { describe, expect, it } from 'vitest';

import { EMERGENCY_PROTOCOLS, type EmergencyDrugCallout } from './emergency';

/**
 * Every dose on a protocol page, multiplied out.
 *
 * A page prints a dose, the volume to draw and the strength of the vial, and
 * nothing checked that the three agree: a draw-up row changed from 2.0 ml to
 * 4.0 ml passed every test in the repo (found by changing doses on purpose,
 * Nov 2026). The numbers were right. This keeps them right: a typo in a
 * volume is a wrong dose in a syringe.
 *
 * It reads the pages as they are written. A row it cannot read fails, so a
 * new way of writing a dose is a decision made here, never a row skipped.
 */

type Unit = 'mcg' | 'mg' | 'g';
const IN_MCG: Readonly<Record<Unit, number>> = { mcg: 1, mg: 1_000, g: 1_000_000 };
const LB_PER_KG = 2.20462;

const NUM = String.raw`\d+(?:\.\d+)?`;
const UNIT = '(mcg|mg|g)';

interface Box {
  readonly where: string;
  readonly sentence: string;
  readonly drug: EmergencyDrugCallout;
}

const BOXES: ReadonlyArray<Box> = EMERGENCY_PROTOCOLS.flatMap((protocol) =>
  protocol.steps.flatMap((step, i) =>
    step.drug
      ? [
          {
            where: `${protocol.id} step ${i + 1} ${step.drug.name}`,
            sentence: step.text,
            drug: step.drug,
          },
        ]
      : [],
  ),
);

const mcg = (amount: string, unit: string): number =>
  Number(amount) * IN_MCG[unit.toLowerCase() as Unit];

/**
 * The strength a text states, in mcg per ml: "20 mg/ml", "0.5 g/ml", or the
 * "1 mg/10 ml" printed on a prefilled syringe. The first one, when a box
 * names a second vial as well.
 */
function strengthIn(text: string): number | null {
  const m = new RegExp(`(${NUM}) ?${UNIT}/(?:(${NUM}) ?)?ml`, 'i').exec(text);
  return m ? mcg(m[1]!, m[2]!) / (m[3] ? Number(m[3]) : 1) : null;
}

/**
 * The amounts a text states, in mcg: "20-40 mg" is two, "324 mg" one. A
 * strength ("4 mg/ml") or a rate by weight ("0.6 mg/lb") is not an amount.
 */
function amountsIn(text: string): number[] {
  const each = new RegExp(`(${NUM})(?: ?- ?(${NUM}))? ?${UNIT}\\b(?!/)`, 'gi');
  return [...text.matchAll(each)].flatMap((m) =>
    m[2] ? [mcg(m[1]!, m[3]!), mcg(m[2], m[3]!)] : [mcg(m[1]!, m[3]!)],
  );
}

/** The millilitres a text states: "1.0-2.0 ml" is two, "2 × 3.0 ml" is six. What is in brackets is a remark. */
function volumesIn(text: string): number[] {
  const plain = text.replace(/\(.*?\)/g, '');
  const times = new RegExp(`(${NUM}) ?× ?(${NUM}) ?ml`, 'i').exec(plain);
  if (times) return [Number(times[1]) * Number(times[2])];
  const m = new RegExp(`(${NUM})(?: ?- ?(${NUM}))? ?ml`, 'i').exec(plain);
  if (!m) return [];
  return m[2] ? [Number(m[1]), Number(m[2])] : [Number(m[1])];
}

/** A dose by weight on the box itself: "0.6 mg/lb", "1 mcg/kg or less". In mcg per lb. */
function ratePerLb(dose: string): number | null {
  const m = new RegExp(`(${NUM}) ?${UNIT}/(lb|kg)`, 'i').exec(dose);
  if (!m) return null;
  return mcg(m[1]!, m[2]!) / (m[3]!.toLowerCase() === 'kg' ? LB_PER_KG : 1);
}

/** Equal as a dose is equal: float dust aside, and the rounding of a weight in pounds. */
const near = (a: number, b: number, tolerance = 0.005): boolean =>
  Math.abs(a - b) <= tolerance * Math.max(a, b);

describe('every dose on a protocol page multiplies out', () => {
  it('has a strength on every box that is drawn into a syringe', () => {
    // A pen, a tablet, a spray and an inhaler are given whole: no volume to draw.
    const noStrength = BOXES.filter((box) => strengthIn(box.drug.concentration ?? '') === null);
    for (const box of noStrength) {
      const givenWhole =
        box.drug.device !== undefined || ['SL', 'PO', 'inhaled'].includes(box.drug.route);
      expect(givenWhole, `${box.where} has no strength`).toBe(true);
      expect(box.drug.volume, `${box.where} states a volume with no strength`).toBeUndefined();
      expect(box.drug.drawTable, `${box.where} has a draw table with no strength`).toBeUndefined();
    }
    expect(BOXES.length - noStrength.length).toBeGreaterThanOrEqual(30);
  });

  it('the dose on the box is its volume times its strength', () => {
    let checked = 0;
    for (const box of BOXES) {
      const strength = strengthIn(box.drug.concentration ?? '');
      if (strength === null) continue;
      const byWeight = ratePerLb(box.drug.dose) !== null;
      const doses = amountsIn(box.drug.dose);
      const volumes = volumesIn(box.drug.volume ?? '');
      if (byWeight) {
        // The dose is a rate, so the box has no one volume: its table carries the weights.
        expect(box.drug.volume, box.where).toMatch(/by weight/);
        expect(box.drug.drawTable?.length ?? 0, `${box.where} has no weights`).toBeGreaterThan(0);
        continue;
      }
      expect(doses.length, `${box.where}: dose "${box.drug.dose}" not read`).toBeGreaterThan(0);
      expect(volumes.length, `${box.where}: volume "${box.drug.volume}" not read`).toBeGreaterThan(
        0,
      );
      // A range is checked at both ends; a box that prints one volume for a range, at its first.
      for (let i = 0; i < Math.min(doses.length, volumes.length); i += 1) {
        expect(
          near(doses[i]!, volumes[i]! * strength),
          `${box.where}: "${box.drug.dose}" is not "${box.drug.volume}" at "${box.drug.concentration}"`,
        ).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(40);
  });

  it('every row of a draw-up table is its volume times its strength', () => {
    let checked = 0;
    for (const box of BOXES) {
      const boxStrength = strengthIn(box.drug.concentration ?? '');
      const rate = ratePerLb(box.drug.dose);
      for (const row of box.drug.drawTable ?? []) {
        const at = `${box.where}: "${row.label}" → "${row.ml}"`;
        // A row for a second vial names its own strength: "10 mg/ml: 8 mg".
        const strength = strengthIn(row.label) ?? boxStrength;
        const weight = /^(\d+) lb \((.+)\)$/.exec(row.label);
        // A row that names only its vial ("1 mg/ml vial") is the box's own dose.
        const dose = amountsIn(weight ? weight[2]! : row.label)[0] ?? amountsIn(box.drug.dose)[0];
        const ml = volumesIn(row.ml)[0];
        expect(strength, `${at}: no strength`).not.toBeNull();
        expect(dose, `${at}: dose not read`).toBeDefined();
        expect(ml, `${at}: volume not read`).toBeDefined();
        expect(near(dose!, ml! * strength!), `${at} does not multiply out`).toBe(true);
        if (weight) {
          expect(rate, `${at}: a weight on a box whose dose is not by weight`).not.toBeNull();
          // Within the rounding of a round number of pounds to a round dose.
          expect(
            near(dose!, Number(weight[1]) * rate!, 0.02),
            `${at} is not ${box.drug.dose}`,
          ).toBe(true);
        } else {
          expect(rate, `${at}: a dose by weight needs the weight on its row`).toBeNull();
        }
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(40);
  });
});

/**
 * The sentence of a step and the box under it are written twice and read as
 * one. "second dose 150 mg" changed to 300 mg in the sentence alone passed
 * every test (Nov 2026).
 */
describe('a step states no dose its own box does not', () => {
  /**
   * A dose the sentence states and its box does not, kept on purpose.
   * Naloxone: the sentence gives the ceiling, the box stops at the 2 mg the
   * cart carries.
   */
  const SENTENCE_ONLY: Readonly<Record<string, ReadonlyArray<number>>> = {
    'oversedation_opioid step 4 Naloxone': [mcg('10', 'mg')],
  };

  const inBox = (drug: EmergencyDrugCallout): number[] =>
    amountsIn(
      [
        drug.dose,
        drug.volume ?? '',
        drug.concentration ?? '',
        drug.notes ?? '',
        ...(drug.drawTable ?? []).map((row) => row.label),
      ].join(' | '),
    );

  it('every dose in a sentence is in the box under it', () => {
    let checked = 0;
    for (const box of BOXES) {
      const known = inBox(box.drug);
      const allowed = SENTENCE_ONLY[box.where] ?? [];
      for (const said of amountsIn(box.sentence)) {
        const found = known.some((k) => near(k, said)) || allowed.some((k) => near(k, said));
        expect(found, `${box.where}: "${box.sentence}" states a dose its box does not`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(10);
    // An exception that no longer applies is taken off the list, not left to hide the next one.
    for (const [where, amounts] of Object.entries(SENTENCE_ONLY)) {
      const box = BOXES.find((b) => b.where === where);
      expect(box, `${where} is not a step any more`).toBeDefined();
      const said = amountsIn(box!.sentence);
      const known = inBox(box!.drug);
      for (const amount of amounts) {
        expect(
          said.some((s) => near(s, amount)),
          `${where} no longer states it`,
        ).toBe(true);
        expect(
          known.some((k) => near(k, amount)),
          `${where}: the box states it now`,
        ).toBe(false);
      }
    }
  });

  it('a second dose in a sentence is the second dose of its box', () => {
    const second = new RegExp(`second dose (${NUM}) ?${UNIT}\\b`, 'gi');
    let checked = 0;
    for (const box of BOXES) {
      const said = [...box.sentence.matchAll(second)].map((m) => mcg(m[1]!, m[2]!));
      if (said.length === 0) continue;
      const fromTable = (box.drug.drawTable ?? [])
        .filter((row) => /\b(2nd|second) dose\b|\brepeat\b/i.test(row.label))
        .flatMap((row) => amountsIn(row.label).slice(0, 1));
      const fromNotes = [...(box.drug.notes ?? '').matchAll(second)].map((m) => mcg(m[1]!, m[2]!));
      const known = [...fromTable, ...fromNotes];
      expect(known.length, `${box.where}: the box names no second dose`).toBeGreaterThan(0);
      for (const amount of said) {
        expect(
          known.every((k) => near(k, amount)),
          `${box.where}: "${box.sentence}" and its box disagree on the second dose`,
        ).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(1);
  });
});
