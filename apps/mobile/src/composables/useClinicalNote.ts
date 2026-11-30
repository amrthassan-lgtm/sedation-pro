import { computed, type ComputedRef } from 'vue';
import { storeToRefs } from 'pinia';

import { useEventLogStore, type LogEvent } from '@/stores/event-log';
import { useIVStore, type IVDoseRecord } from '@/stores/iv';
import { useLocalAnestheticStore } from '@/stores/local';
import { formatAlcoholBucket, usePatientStore } from '@/stores/patient';
import { useRecoveryStore } from '@/stores/recovery';
import { useFormularyStore } from '@/stores/formulary';
import {
  classifyEncounter,
  localCombined,
  type EncounterKind,
  type LocalCombinedResult,
} from '@sedation-pro/clinical';
import { monitorTraceDescription } from '@/config/site';
import { RESCUE_EVENTS } from './emergencyLog';
import { fmtClock as clock, parseCalendarDay } from './format';

/** Single row in the chronological table of the printable note. */
export interface ClinicalNoteRow {
  readonly time: string;
  readonly event: string;
  readonly detail: string;
}

export interface ClinicalNoteSection {
  readonly heading: string;
  readonly rows: ReadonlyArray<readonly [string, string]>;
}

export interface ClinicalNote {
  readonly header: {
    readonly practice: string;
    readonly patient: string;
    readonly mrn: string;
    readonly date: string;
    readonly provider: string;
    readonly assistants: string;
    readonly procedure: string;
  };
  /** Prose paragraphs, in order — main body of the clinical note. */
  readonly narrative: ReadonlyArray<string>;
  readonly sections: ReadonlyArray<ClinicalNoteSection>;
  readonly chronology: ReadonlyArray<ClinicalNoteRow>;
  /**
   * Provider only. The companion signs nothing in the app or on the note;
   * who they are is recorded in the Recovery & Discharge section.
   */
  readonly signatures: {
    readonly providerDataUrl: string | null;
    readonly signedAt: string | null;
  };
  /**
   * Case disposition. `kind` is derived from what was actually given — an
   * `assessment` until a sedative is administered, then `sedation`. A note
   * is only a *final* record once concluded (released / assessment closed);
   * before that it's preliminary. The view and text export declare both so
   * an incomplete or assessment-only note can't be mistaken for a finished
   * full-sedation record.
   */
  readonly disposition: {
    readonly kind: EncounterKind;
    readonly released: boolean;
    readonly at: string | null;
  };
  /** ISO date string of when the note was rendered — printed in the footer. */
  readonly generatedAt: string;
}

/**
 * Identification clause that opens the narrative — "Jane Doe, a 47-year-old
 * (MRN-4471)," ready to take a verb. The age appositive is set off with the
 * commas English requires, and the MRN label is skipped when the stored
 * identifier already begins with "MRN" (users routinely type "MRN-1234" into
 * the MRN field, which used to render as "MRN MRN-1234").
 */
export function patientIntro(name: string, age: number | null, mrn: string): string {
  const who = name.trim() || '[patient]';
  const id = mrn.trim();
  const idClause = id === '' ? '' : /^mrn/i.test(id) ? ` (${id})` : ` (MRN ${id})`;
  if (age !== null) return `${who}, a ${age}-year-old${idClause},`;
  return `${who}${idClause}`;
}

function fmtClock(ms: number | null | undefined): string {
  return clock(ms) ?? '—';
}

/** The signing time, with its date in front when it is not the day of service. */
function fmtSignedAt(at: number, serviceAt: number): string {
  const time = fmtClock(at);
  if (new Date(at).toDateString() === new Date(serviceAt).toDateString()) return time;
  const day = new Date(at).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${day}, ${time}`;
}

function fmtDate(s: string | null | undefined): string {
  if (!s) return '—';
  const d = parseCalendarDay(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/**
 * A few details read as one dotted line; the Phase 1 snapshot carries
 * dozens, which becomes one unreadable cell. Past four entries each pair
 * takes its own line (the table cell preserves line breaks; the text
 * export rejoins them).
 */
const DETAIL_LINES_FROM = 5;

/**
 * The note states what was given and names no limit (owner, Nov 2026): a
 * ceiling, a percentage of one or a word like "safe" is the app's own
 * inference, and on a record it reads as the doctor's. Oral dose rows logged
 * before this rule carry the ceiling as a detail; it is not printed.
 */
const INFERRED_LIMIT_DETAILS: ReadonlySet<string> = new Set(['Weight-based max']);

function fmtDetail(details: Readonly<Record<string, string>>): string {
  const entries = Object.entries(details).filter(
    ([k, v]) => v && v !== '—' && !INFERRED_LIMIT_DETAILS.has(k),
  );
  if (entries.length === 0) return '';
  const pairs = entries.map(([k, v]) => `${k}: ${v}`);
  return pairs.join(entries.length >= DETAIL_LINES_FROM ? '\n' : ' · ');
}

const OSA_LABELS: Record<string, string> = {
  none: 'no known OSA',
  'osa-diagnosed': 'diagnosed OSA',
  'cpap-prescribed': 'CPAP-prescribed OSA',
};

const SMOKING_LABELS: Record<string, string> = {
  never: 'non-smoker',
  current: 'current smoker',
  former: 'former smoker',
};

/**
 * The assessment and recovery tables print the word on the button that was
 * tapped (owner, Nov 2026). The stored codes ("osa-diagnosed", "never",
 * "good") are the app's own and do not belong on a clinical record. The log
 * keeps them, so an open case never logs a change that was not made.
 */
const OSA_BUTTON: Record<string, string> = {
  none: 'None',
  'osa-diagnosed': 'OSA',
  'cpap-prescribed': 'CPAP',
};
const SMOKING_BUTTON: Record<string, string> = {
  never: 'Never',
  current: 'Current',
  former: 'Former',
};
const RATING_BUTTON: Record<string, string> = {
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
};

function asTapped(labels: Record<string, string>, code: string): string {
  return code ? (labels[code] ?? code) : '—';
}

/**
 * Compose the clinical note from every store. Returns a structured shape the
 * view renders; the same shape is the seam for future PDF generation.
 *
 * The note is *derived* — never mutates store state, never reads twice from
 * the DOM. Same data object feeds the in-app preview and any downstream
 * print / share / export.
 */
export function useClinicalNote(): ComputedRef<ClinicalNote> {
  const patient = usePatientStore();
  // Letterhead and narrative both name the practice, and a second office
  // renames it in Settings — so it is read from the active formulary rather
  // than the shipped constant.
  const formulary = useFormularyStore();
  const iv = useIVStore();
  const local = useLocalAnestheticStore();
  const recovery = useRecoveryStore();
  const eventLog = useEventLogStore();

  const { events } = storeToRefs(eventLog);

  return computed<ClinicalNote>(() => {
    // The case's own day, from its last logged event, not the day the note is
    // opened: a note sent the morning after carried the wrong date of service.
    const lastEvent = events.value[events.value.length - 1];
    const serviceAt = lastEvent ? lastEvent.timestamp : Date.now();

    // The kind of visit, worked out once: the status line, the opening
    // sentence and the closing one all read it, so they cannot disagree.
    // Bedtime pre-med is take-home, not an in-office sedative → excluded by
    // not being one of these inputs.
    const kind = classifyEncounter({
      oralPremedGiven: events.value.some((e) => e.event === 'Preoperative Oral Dose'),
      ivMedGiven: iv.doses.length > 0,
    });
    const serviceDate = new Date(serviceAt).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    // -------- Pre-sedation summary (key/value table) -----------------------

    const preSedation: Array<readonly [string, string]> = [
      ['Name', patient.name || '—'],
      ['MRN', patient.mrn || '—'],
      ['Age', patient.age !== null ? `${patient.age} years` : '—'],
      [
        'Weight / Height',
        patient.weightLb !== null && patient.heightIn !== null
          ? `${patient.weightLb} lb · ${patient.heightIn} in`
          : '—',
      ],
      ['BMI', patient.bmi ? `${patient.bmi.value.toFixed(1)} (${patient.bmi.category})` : '—'],
      ['ASA classification', patient.asaClass || '—'],
      ['Mallampati score', patient.mallampati || '—'],
      ['OSA / CPAP history', asTapped(OSA_BUTTON, patient.osaStatus)],
      ['Smoking status', asTapped(SMOKING_BUTTON, patient.smokingStatus)],
      [
        'Baseline BP',
        patient.baselineBp.sbp !== null && patient.baselineBp.dbp !== null
          ? `${patient.baselineBp.sbp}/${patient.baselineBp.dbp} mmHg`
          : '—',
      ],
      [
        'Diabetic',
        patient.diabetic
          ? patient.baselineGlucose
            ? `Yes — baseline glucose ${patient.baselineGlucose} mg/dL`
            : 'Yes'
          : 'No',
      ],
      ['Drug-interaction check (Epocrates)', patient.medsVerified ? 'Verified' : '—'],
      ['NPO confirmed', patient.npoConfirmed ? 'Yes (≥6h solids / ≥2h liquids)' : '—'],
      ['Date of last medical exam', fmtDate(patient.lastExamDate)],
      ['Current medications', patient.medicationsList.trim() || '—'],
      // A blank field used to print "NKDA", which asserts to a reader that
      // the patient has no known drug allergies — a claim nobody made. NKDA
      // now appears only when the clinician ticked it, and a field that was
      // somehow left blank says so instead of inventing an answer.
      [
        'Known allergies',
        patient.allergiesList.trim() || (patient.nkdaConfirmed ? 'NKDA' : 'Not recorded'),
      ],
      ['Past hospitalisations', patient.hospitalisations.trim() || '—'],
      ['Past surgeries', patient.surgeries.trim() || '—'],
      ['Anesthesia history', patient.anesthesiaHistory.trim() || '—'],
      ['Family history', patient.familyHistory.trim() || '—'],
      ...(patient.smokingStatus === 'current'
        ? [
            [
              'Cigarettes / day',
              patient.cigarettesPerDay !== null ? `${patient.cigarettesPerDay}` : '—',
            ] as const,
          ]
        : []),
      ['Alcohol (drinks/week)', formatAlcoholBucket(patient.alcoholPerWeek)],
      ['Recreational drugs', patient.recreationalDrugs.trim() || 'Denies'],
      ['EKG placed', patient.ekgPlaced ? 'Yes' : '—'],
      ['Emergency drugs accessible', patient.emergencyDrugsAvailable ? 'Yes' : '—'],
      ['Monitors functional', patient.monitoringEquipmentChecked ? 'Yes' : '—'],
    ];

    // -------- Pre-operative oral sedation ----------------------------------
    // Derived from the dose events Phase 2 stamps: the dose and the route,
    // as given. No ceiling is printed beside it (see INFERRED_LIMIT_DETAILS).

    const oralRows: Array<readonly [string, string]> = [];
    for (const e of events.value) {
      if (e.event !== 'Preoperative Oral Dose') continue;
      const drug = e.details.Drug ?? 'Oral anxiolytic';
      const dose = e.details.Dose ?? '—';
      const route = e.details.Route ?? 'PO';
      oralRows.push([drug, `${dose} ${route}`]);
    }
    if (oralRows.length === 0) {
      oralRows.push(['Pre-operative oral sedation', 'None administered']);
    }

    // -------- IV sedation totals -------------------------------------------

    /** "7.0 mg IV", or "5.0 mg IV and 10.0 mg IM": the record names the route each dose took. */
    const byRoute = (drug: IVDoseRecord['drug'], unit: 'mg' | 'mcg', digits: number): string => {
      const parts: string[] = [];
      for (const route of ['IV', 'IM'] as const) {
        const total = iv.doses
          .filter((d) => d.drug === drug && (d.route ?? 'IV') === route)
          .reduce((sum, d) => sum + (d[unit] ?? 0), 0);
        if (total > 0) parts.push(`${total.toFixed(digits)} ${unit} ${route}`);
      }
      return parts.join(' and ');
    };
    const ivRows: Array<readonly [string, string]> = [];
    if (iv.versedTotalMg > 0) ivRows.push(['Midazolam (Versed)', byRoute('versed', 'mg', 1)]);
    if (iv.fentanylTotalMcg > 0) ivRows.push(['Fentanyl', byRoute('fentanyl', 'mcg', 0)]);
    if (iv.zofranTotalMg > 0) ivRows.push(['Ondansetron (Zofran)', byRoute('zofran', 'mg', 0)]);
    const flumazenilTotal = iv.doses
      .filter((d) => d.drug === 'flumazenil')
      .reduce((sum, d) => sum + (d.mg ?? 0), 0);
    const naloxoneTotal = iv.doses
      .filter((d) => d.drug === 'naloxone')
      .reduce((sum, d) => sum + (d.mg ?? 0), 0);
    if (flumazenilTotal > 0) ivRows.push(['Flumazenil (reversal)', byRoute('flumazenil', 'mg', 1)]);
    if (naloxoneTotal > 0) ivRows.push(['Naloxone (reversal)', byRoute('naloxone', 'mg', 1)]);
    if (ivRows.length === 0) ivRows.push(['IV sedation', 'None administered']);

    // -------- Local anesthetic totals --------------------------------------

    let localResult: LocalCombinedResult | null = null;
    const localRows: Array<readonly [string, string]> = [];
    if (patient.weightLb && local.doses.length > 0) {
      localResult = localCombined(
        local.doses.map((d) => ({ drugId: d.drugId, carpules: d.carpules, givenAt: d.givenAt })),
        patient.weightLb,
        Date.now(),
      );
      for (const row of localResult.perDrug) {
        localRows.push([
          row.name,
          `${row.carpulesGiven} carpule${row.carpulesGiven === 1 ? '' : 's'} · ${row.totalMgGiven.toFixed(0)} mg total`,
        ]);
      }
    } else {
      localRows.push(['Local anesthesia', 'None administered']);
    }

    // -------- Recovery + discharge -----------------------------------------

    // Doses and times logged from a protocol page. The note describes none
    // of them; it only must not contradict them.
    const hasRescueEvents = events.value.some((e) => RESCUE_EVENTS.has(e.event));
    const recoveryRows: Array<readonly [string, string]> = [
      [
        'Recovery vitals',
        recovery.endHr !== null || recovery.endBpSys !== null || recovery.endSpo2 !== null
          ? `HR ${recovery.endHr ?? '—'} · BP ${recovery.endBpSys ?? '—'}/${recovery.endBpDia ?? '—'} · SpO₂ ${recovery.endSpo2 ?? '—'}%`
          : 'Not transcribed — see the monitor printout',
      ],
      /**
       * The continuous SpO₂ trace lives on the monitor's output (see the
       * site profile), which reaches the patient's chart. This note is a transcription of moments;
       * that strip is the actual monitoring record for the whole case, and a
       * reader needs to be told it exists and where it is — otherwise the
       * note reads as the only evidence of monitoring, which understates it.
       */
      [
        'SpO₂ trend printout',
        recovery.discharge['pulseOxPrinted'] === true ? monitorTraceDescription() : 'Not confirmed',
      ],
    ];
    if (patient.diabetic) {
      // Diabetic patients carry a glucose trend through the encounter — baseline
      // (Phase 1) → pre-op (Phase 3) → sedation level (Phase 3) → recovery
      // (Phase 4). Surface them in one row so the chart shows the trajectory
      // at a glance for QA / billing review.
      const points = [
        patient.baselineGlucose !== null ? `baseline ${patient.baselineGlucose}` : null,
        iv.preOpGlucose !== null ? `pre-op ${iv.preOpGlucose}` : null,
        iv.sedGlucose !== null ? `sedation ${iv.sedGlucose}` : null,
        recovery.endGlucose !== null ? `recovery ${recovery.endGlucose}` : null,
      ].filter((p): p is string => p !== null);
      recoveryRows.push(['Glucose trend (mg/dL)', points.length > 0 ? points.join(' → ') : '—']);
    }
    recoveryRows.push(
      ['Patient response', recovery.endResponse || '—'],
      ['Ambulatory', recovery.ambulatory ? 'Yes' : 'No'],
      ['Oriented ×3', recovery.orientedX3 ? 'Yes' : 'No'],
      ['Nausea / vomiting', recovery.nauseaOrVomiting ? 'Yes' : 'No'],
      ['Excessive bleeding', recovery.excessiveBleeding ? 'Yes' : 'No'],
      [
        'Responsible companion',
        recovery.companionDocumented
          ? `${recovery.companionName} (${recovery.companionRelation})`
          : '—',
      ],
      [
        'Prescriptions given',
        recovery.prescriptions.trim() === '' ? 'None' : recovery.prescriptions.trim(),
      ],
      ['Sedation quality rating', asTapped(RATING_BUTTON, recovery.sedationRating)],
      [
        'Sedation complications',
        recovery.sedationComplications.trim() === ''
          ? // A blank box must not print "None" above a record that shows otherwise.
            hasRescueEvents
            ? 'See chronological record'
            : 'None'
          : recovery.sedationComplications.trim(),
      ],
      [
        'Venipuncture complications',
        recovery.venipunctureComplications.trim() === ''
          ? 'None'
          : recovery.venipunctureComplications.trim(),
      ],
      [
        'Procedure notes',
        recovery.procedureNotes.trim() === '' ? '—' : recovery.procedureNotes.trim(),
      ],
      [
        'Bathroom breaks',
        recovery.bathroomBreaks === 0
          ? '0'
          : recovery.bathroomBreaks >= 3
            ? '3 or more'
            : String(recovery.bathroomBreaks),
      ],
      [
        'Return visit',
        recovery.returnVisitPlan === 'prn'
          ? 'PRN · return as needed'
          : recovery.returnVisitPlan === 'scheduled'
            ? `Scheduled · ${fmtDate(recovery.returnVisitDate)}`
            : '—',
      ],
      ['IV catheter removed', fmtClock(recovery.ivOutAt)],
      // The same stamp, named for the button that set it: on an assessment-only
      // visit that button reads "Complete Assessment" and nobody was released.
      [
        kind === 'assessment' ? 'Assessment completed' : 'Patient released',
        fmtClock(recovery.releasedAt),
      ],
    );

    // -------- Narrative paragraphs -----------------------------------------
    // Conditional prose so the note reads like a real chart entry, not a
    // dump of fields. Each paragraph adapts to what was actually documented.

    const narrative: string[] = [];

    // Para 1 — Identification + procedure
    {
      const intro = patientIntro(patient.name, patient.age, patient.mrn);
      const procedure = patient.procedure?.trim() ?? '';
      const prov = patient.provider?.trim() || 'the attending provider';
      const asst = patient.assistants?.trim();
      const asstSentence = asst ? ` Dental assistant: ${asst}.` : '';
      const who = `${intro} presented to ${formulary.practiceName} on ${serviceDate}`;
      // An assessment-only visit says so (owner, Nov 2026). It used to open
      // "for <procedure> under moderate IV sedation" on a day nothing was
      // given, under a status line that read "sedation deferred".
      const why =
        kind === 'assessment'
          ? `for a pre-sedation assessment.${procedure ? ` Planned procedure: ${procedure}.` : ''}`
          : `for ${procedure || 'a planned dental procedure'} under moderate IV sedation.`;
      narrative.push(`${who} ${why} Attending provider: ${prov}.${asstSentence}`);
    }

    // Para 2 — Pre-sedation findings
    {
      const sentences: string[] = [];
      const asa = patient.asaClass ? `ASA ${patient.asaClass}` : null;
      const mall = patient.mallampati ? `Mallampati Class ${patient.mallampati}` : null;
      const bmi = patient.bmi
        ? `BMI ${patient.bmi.value.toFixed(1)} (${patient.bmi.category})`
        : null;
      const classBits = [asa, mall, bmi].filter(Boolean);
      if (classBits.length > 0) {
        sentences.push(
          `Pre-sedation assessment classified the patient as ${classBits.join(', ')}.`,
        );
      }
      const vitals: string[] = [];
      if (patient.baselineBp.sbp !== null && patient.baselineBp.dbp !== null) {
        vitals.push(`BP ${patient.baselineBp.sbp}/${patient.baselineBp.dbp} mmHg`);
      }
      if (patient.baselineSpo2 !== null) vitals.push(`SpO₂ ${patient.baselineSpo2}%`);
      if (vitals.length > 0) sentences.push(`Baseline vitals: ${vitals.join(', ')}.`);

      const flags: string[] = [];
      if (patient.osaStatus && patient.osaStatus !== 'none' && OSA_LABELS[patient.osaStatus]) {
        flags.push(OSA_LABELS[patient.osaStatus] as string);
      }
      if (patient.smokingStatus && patient.smokingStatus !== 'never') {
        flags.push(SMOKING_LABELS[patient.smokingStatus] ?? patient.smokingStatus);
      }
      if (patient.diabetic) flags.push('diabetic');
      if (flags.length > 0) sentences.push(`Relevant history: ${flags.join(', ')}.`);

      if (patient.medsVerified) {
        sentences.push('Drug interactions verified via Epocrates prior to sedation.');
      }
      if (patient.npoConfirmed) sentences.push('NPO status was confirmed.');

      if (sentences.length > 0) narrative.push(sentences.join(' '));
    }

    // Para — Pre-operative oral sedation (if any)
    {
      const oral = events.value.filter((e) => e.event === 'Preoperative Oral Dose');
      if (oral.length > 0) {
        const parts = oral.map((e) => {
          const drug = e.details.Drug ?? 'oral anxiolytic';
          const dose = e.details.Dose ?? '';
          return `${drug} ${dose} PO`;
        });
        narrative.push(`Pre-operative oral sedation: ${parts.join('; ')}.`);
      }
    }

    // Para 3 — Sedation course
    {
      const sentences: string[] = [];
      if (iv.ivStarted) {
        const gauge = iv.ivCatheterGauge.trim();
        const site = iv.ivSite.trim();
        const fluid = iv.ivFluid.trim();
        const attempts =
          iv.ivCatheterAttempts === 1 ? '1 attempt' : `${iv.ivCatheterAttempts} attempts`;
        const gaugePart = gauge ? ` (${gauge}g)` : '';
        const sitePart = site ? ` in the ${site}` : '';
        const placement = `An IV catheter${gaugePart} was placed${sitePart} after ${attempts}`;
        sentences.push(fluid ? `${placement}; ${fluid} was initiated.` : `${placement}.`);
      }
      // What was given, as totals by route. No "sedation achieved" and no
      // "titrated to effect": the note states what was recorded, never a
      // conclusion, and these totals can include a rescue dose.
      const meds: string[] = [];
      if (iv.versedTotalMg > 0) meds.push(`midazolam ${byRoute('versed', 'mg', 1)}`);
      if (iv.fentanylTotalMcg > 0) meds.push(`fentanyl ${byRoute('fentanyl', 'mcg', 0)}`);
      if (iv.zofranTotalMg > 0) meds.push(`ondansetron ${byRoute('zofran', 'mg', 0)}`);
      if (meds.length > 0) sentences.push(`Medications given: ${meds.join(', ')}.`);
      if (iv.procedureStartedAt !== null) {
        sentences.push(`Procedure commenced at ${fmtClock(iv.procedureStartedAt)}.`);
      }
      if (sentences.length > 0) narrative.push(sentences.join(' '));
    }

    // Para 4 — Local anesthesia (if any)
    if (localResult && localResult.perDrug.length > 0) {
      const parts = localResult.perDrug.map(
        (row) => `${row.name} ×${row.carpulesGiven} carpule${row.carpulesGiven === 1 ? '' : 's'}`,
      );
      narrative.push(`Local anesthesia: ${parts.join(', ')}.`);
    }

    // Para 5 — Reversal (if any)
    if (flumazenilTotal > 0 || naloxoneTotal > 0) {
      const lines: string[] = [];
      if (flumazenilTotal > 0) {
        lines.push(
          `Flumazenil ${byRoute('flumazenil', 'mg', 1)} given for benzodiazepine reversal; post-reversal monitoring extended to 120 minutes per protocol.`,
        );
      }
      if (naloxoneTotal > 0) {
        lines.push(
          `Naloxone ${byRoute('naloxone', 'mg', 1)} given for opioid reversal; patient monitored for re-sedation as naloxone half-life is shorter than the opioid administered.`,
        );
      }
      narrative.push(lines.join(' '));
    }

    // Para 6 — Recovery + discharge
    {
      const sentences: string[] = [];
      const tolerance: string[] = [];
      if (recovery.ambulatory) tolerance.push('ambulatory');
      if (recovery.orientedX3) tolerance.push('oriented ×3');
      if (tolerance.length > 0) {
        sentences.push(`Patient was ${tolerance.join(' and ')} prior to discharge.`);
      }
      const concerns: string[] = [];
      if (recovery.nauseaOrVomiting) concerns.push('nausea or vomiting');
      if (recovery.excessiveBleeding) concerns.push('excessive bleeding');
      if (concerns.length > 0) {
        sentences.push(`Noted concerns at discharge: ${concerns.join(', ')}.`);
      }
      if (recovery.endHr || recovery.endBpSys || recovery.endSpo2) {
        const vitals: string[] = [];
        if (recovery.endHr !== null) vitals.push(`HR ${recovery.endHr}`);
        if (recovery.endBpSys !== null && recovery.endBpDia !== null) {
          vitals.push(`BP ${recovery.endBpSys}/${recovery.endBpDia}`);
        }
        if (recovery.endSpo2 !== null) vitals.push(`SpO₂ ${recovery.endSpo2}%`);
        sentences.push(`Recovery vitals: ${vitals.join(', ')}.`);
      }
      if (recovery.ivOutAt !== null) {
        sentences.push(`IV catheter was removed at ${fmtClock(recovery.ivOutAt)}.`);
      }
      if (recovery.companionDocumented) {
        const verbal = recovery.discharge.verbalInstructionsGiven === true;
        const written = recovery.discharge.writtenInstructionsGiven === true;
        const given =
          verbal && written ? 'Verbal and written' : verbal ? 'Verbal' : written ? 'Written' : null;
        if (given !== null) {
          sentences.push(`${given} post-op instructions were given to the companion.`);
        }
      }
      // The one sentence about leaving is written from the Release Patient
      // stamp and nothing else (owner, Nov 2026). The companion's name is
      // filled in from the caregiver before anyone has left, so a name on
      // file used to print "was discharged accompanied by" on a note whose
      // own header read "patient not yet released".
      if (recovery.releasedAt !== null) {
        if (kind === 'assessment') {
          // The stamp of "Complete Assessment": nobody was sedated, so nobody
          // was released, and no companion is named with it.
          sentences.push(`Assessment completed at ${fmtClock(recovery.releasedAt)}.`);
        } else {
          const companion = recovery.companionDocumented
            ? `, accompanied by ${recovery.companionName} (${recovery.companionRelation})`
            : '';
          sentences.push(`Patient was released at ${fmtClock(recovery.releasedAt)}${companion}.`);
        }
      }
      const rx = recovery.prescriptions.trim();
      if (rx !== '') {
        sentences.push(`Prescriptions provided: ${rx}.`);
      }
      if (sentences.length > 0) narrative.push(sentences.join(' '));
    }

    // -------- Chronology table --------------------------------------------

    // A case can span two visits. Rows carry a clock time only, so a row
    // from an earlier day than the latest one names its date, or the
    // assessment would read as if it happened on the day of sedation.
    const serviceDay = new Date(serviceAt).toDateString();
    const chronology: ClinicalNoteRow[] = events.value.map((e: LogEvent) => {
      const detail = fmtDetail(e.details);
      const when = new Date(e.timestamp);
      if (when.toDateString() === serviceDay) {
        return { time: fmtClock(e.timestamp), event: e.event, detail };
      }
      const day = `On ${when.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}`;
      const joiner = detail.includes('\n') ? '\n' : ' · ';
      return {
        time: fmtClock(e.timestamp),
        event: e.event,
        detail: detail === '' ? day : `${day}${joiner}${detail}`,
      };
    });

    // The time ink first went on the pad. A signature from before that was
    // recorded prints no time rather than a wrong one.
    const signedAt = recovery.providerSignatureDataUrl ? recovery.providerSignedAt : null;

    return {
      header: {
        practice: formulary.practiceName,
        patient: patient.name || '[Patient Name]',
        mrn: patient.mrn || '—',
        date: serviceDate,
        provider: patient.provider || '—',
        assistants: patient.assistants?.trim() || '—',
        procedure: patient.procedure?.trim() || 'Moderate IV sedation',
      },
      narrative,
      sections: [
        { heading: 'Pre-Sedation Assessment', rows: preSedation },
        { heading: 'Pre-Operative Sedation', rows: oralRows },
        { heading: 'IV Sedation Totals', rows: ivRows },
        { heading: 'Local Anesthesia', rows: localRows },
        { heading: 'Recovery & Discharge', rows: recoveryRows },
      ],
      chronology,
      signatures: {
        providerDataUrl: recovery.providerSignatureDataUrl,
        signedAt: signedAt === null ? null : fmtSignedAt(signedAt, serviceAt),
      },
      disposition: {
        kind,
        released: recovery.releasedAt !== null,
        at: recovery.releasedAt !== null ? fmtClock(recovery.releasedAt) : null,
      },
      generatedAt: new Date().toLocaleString(),
    };
  });
}
