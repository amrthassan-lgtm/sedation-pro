/**
 * Emergency inventory — the practice's physical crash-cart stock: drugs,
 * sedation-cart items, and the dated AED consumables, transcribed from
 * the paper inventory sheet (2026-08).
 *
 * This file IS the source of truth, by the practice owner's choice:
 * stock changes are made here (via a Claude session or a GitHub edit),
 * committed, and every device picks up the new list on the next deploy.
 * The app never edits inventory on-device — that keeps all tablets and
 * phones showing the same list with zero sync machinery.
 *
 * Expirations follow the pharma month convention: `'YYYY-MM'` means
 * usable through the LAST day of that month (the engine's
 * `expiryStatus` resolves this). An empty `expiresOn` marks stock whose
 * expiry is unknown — the inventory screen surfaces it as needing
 * attention until a real date lands here.
 */

export interface InventoryItem {
  /** Stable slug used as the render key; never reuse across drugs. */
  readonly id: string;
  readonly drug: string;
  /** Strength / form as printed on the packaging. */
  readonly description: string;
  /** '' when not yet known (item on order or label unread). */
  readonly lot: string;
  /** '' for equipment (no NDC assigned) and for drug stock unread. */
  readonly ndc: string;
  readonly quantity: number;
  /** 'YYYY-MM' (or 'YYYY-MM-DD'); '' when unknown. */
  readonly expiresOn: string;
  /** Replacement purchase in flight. */
  readonly onOrder?: {
    readonly sku: string;
    /** Form change vs the current row, e.g. spray → tablets. */
    readonly substitution?: string;
  };
  /**
   * Opt-in link to `EMERGENCY_PROTOCOLS` drug-callout names (exact
   * spelling — a vitest tripwire verifies each against the real
   * protocol data). Absence renders NOTHING on protocol screens, never
   * "not stocked". The infiltration lidocaines deliberately carry no
   * mapping: they must never satisfy a 'Cardiac Lidocaine' lookup
   * (wrong-vial hazard).
   */
  readonly protocolDrugNames?: ReadonlyArray<string>;
  /**
   * Equipment only: the emergency protocols (by id) this device is used in,
   * so a protocol page can show whether its kit is in date. Kept separate
   * from `protocolDrugNames` on purpose: a device must never satisfy a drug
   * callout. Vitest invariants enforce equipment-only and real protocol ids.
   */
  readonly protocolIds?: ReadonlyArray<string>;
  /**
   * 'sedation' marks sedation-cart stock (controlled substances + oral
   * premeds) tracked alongside the crash cart in this one list, per the
   * owner's choice. 'equipment' marks dated non-drug stock — AED pads
   * and battery, airway and O₂ supplies, IV supplies — which expires like
   * a drug and strands the rescue it serves when it lapses, so it earns
   * the same banner and reorder pressure. A supply whose expiry has not
   * been found yet is listed with an empty date on purpose (owner, 2026-11):
   * it stays in "needs attention" until someone reads the outer box.
   * Equipment never carries `protocolDrugNames` (a vitest invariant):
   * protocol callouts name drugs, and a pad must never satisfy one.
   * Absent = emergency kit.
   */
  readonly category?: 'sedation' | 'equipment';
  /**
   * Milligrams in one counted unit (one vial, syringe or bottle — whatever
   * `quantity` counts). Only rows for a drug in `PROTOCOL_COURSES` need it;
   * a vitest invariant enforces that, so the full-course check can never
   * silently skip a lot.
   */
  readonly mgPerUnit?: number;
  /**
   * Listed so the kit is complete (the Florida moderate-sedation rule names
   * it) but its date has not been read yet. Kept out of every warning count
   * and shown under "Awaiting photo" instead, so known gaps in the
   * paperwork never inflate the red badge. Only meaningful with an empty
   * `expiresOn`; a vitest invariant enforces that, and that such a row
   * never satisfies a protocol callout.
   */
  readonly awaitingPhoto?: boolean;
  /**
   * Confirmed on hand, and has no expiry by nature (a scale, a light, a CPR
   * board). Listed for the kit's completeness, never a warning, and shown
   * under "No expiry" rather than "In date". Same invariants as
   * `awaitingPhoto`: empty `expiresOn`, no protocol mapping, and never both
   * flags on one row.
   */
  readonly noExpiry?: boolean;
  /** Free-text action note for humans (NOT order tracking — see onOrder). */
  readonly notes?: string;
}

/** Vintage of the transcribed paper sheet — bump when re-verifying stock. */
export const INVENTORY_AS_OF = '2026-11';

/**
 * What one full protocol course of a drug needs, so the inventory can say
 * "in date, but not enough". Expiry alone missed this: a single in-date
 * 1 mg atropine syringe reads OK while the bradycardia protocol can call
 * for 3 mg. Each `protocolPhrase` must appear in that drug's protocol
 * callout (a vitest tripwire), so a protocol edit that changes the course
 * fails the suite instead of leaving a stale number here.
 */
export interface ProtocolCourse {
  /** Protocol drug-callout name, exactly as in `protocolDrugNames`. */
  readonly drug: string;
  readonly needMg: number;
  /** Shown to the clinician: how the protocol adds up to `needMg`. */
  readonly basis: string;
  readonly protocolPhrase: string;
}

export const PROTOCOL_COURSES: ReadonlyArray<ProtocolCourse> = [
  {
    drug: 'Atropine',
    needMg: 3,
    basis: '1 mg every 3–5 min, max 3 mg',
    protocolPhrase: 'max 3 mg',
  },
  {
    drug: 'Adenosine',
    needMg: 18,
    basis: '6 mg, then 12 mg (AHA 2025)',
    protocolPhrase: '12 mg (2nd dose)',
  },
  {
    drug: 'Flumazenil',
    needMg: 1,
    basis: '0.2 mg increments, max 1.0 mg',
    protocolPhrase: 'max 1.0 mg',
  },
  {
    drug: 'Nitroglycerin',
    needMg: 1.2,
    basis: '0.4 mg every 5 min, max 3 doses',
    protocolPhrase: 'max 3 doses',
  },
  {
    drug: 'Naloxone',
    needMg: 2,
    basis: '0.4 mg doses, up to 2 mg',
    protocolPhrase: '2 mg (five 1 ml vials',
  },
  {
    // The alternative steroid: one 4 mg vial reads "in stock" against a dose
    // that starts at 8 mg.
    drug: 'Dexamethasone',
    needMg: 8,
    basis: '8 to 12 mg in one dose',
    protocolPhrase: '8 mg (two 1 ml vials)',
  },
];

export const EMERGENCY_INVENTORY: ReadonlyArray<InventoryItem> = [
  {
    id: 'epi-autoinjector-015',
    drug: 'Epinephrine Injection',
    description: 'Auto-injector 0.15 mg',
    lot: 'G250809Z',
    ndc: '0115-1695-30',
    quantity: 1,
    expiresOn: '2027-04',
    protocolDrugNames: ['Epinephrine'],
    // Owner (Nov 2026): keep permanently, reorder before expiry. Not required
    // for the adult moderate-sedation permit; kept for any child in the office.
    notes: 'Pediatric dose, kept for any child in the office',
  },
  {
    id: 'epi-autoinjector-03',
    drug: 'Epinephrine Injection',
    description: 'Auvi-Q auto-injector 0.3 mg',
    lot: '000011714486',
    ndc: '60842-023-02',
    quantity: 1,
    expiresOn: '2028-01-17',
    // Arrived 2026-11-09 (Young inv 3747995), replacing the expired EpiPen 0.3.
    protocolDrugNames: ['Epinephrine'],
  },
  {
    id: 'glucose-gel',
    drug: 'TRUEplus Glucose Gel',
    description: 'Oral glucose gel 15 g — 32 mL pouch',
    lot: '50889',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-03',
    // Owner/purchasing note (kept out of the screen): Lot and expiry are embossed on the pouch seal (50889 · 03/2029)
  },
  {
    id: 'adenosine-12-a',
    drug: 'Adenosine Injection',
    description: '12 mg / 4 mL — Simplist prefilled syringe',
    lot: '16UA2714',
    ndc: '63323-651-23',
    quantity: 1,
    mgPerUnit: 12,
    expiresOn: '2026-12',
    protocolDrugNames: ['Adenosine'],
    // Owner/purchasing note (kept out of the screen): Not reordered: the 6 mg vials cover the 18 mg course
    notes: 'The 6 mg vials cover the full 18 mg course',
  },
  {
    id: 'adenosine-6',
    drug: 'Adenosine Injection',
    description: '6 mg / 2 mL',
    lot: '6037350',
    ndc: '63323-651-00',
    quantity: 1,
    mgPerUnit: 6,
    expiresOn: '2028-04',
    protocolDrugNames: ['Adenosine'],
  },
  {
    id: 'adenosine-12-b',
    drug: 'Adenosine Injection',
    description: '12 mg / 4 mL',
    lot: '6033978',
    ndc: '63323-651-01',
    quantity: 1,
    mgPerUnit: 12,
    expiresOn: '2026-11',
    protocolDrugNames: ['Adenosine'],
    // Owner/purchasing note (kept out of the screen): Not reordered: the 6 mg vials cover the 18 mg course
    notes: 'The 6 mg vials cover the full 18 mg course',
  },
  {
    id: 'amiodarone-150-a',
    drug: 'Amiodarone HCl',
    description: '150 mg / 3 mL',
    lot: '25050731',
    ndc: '0143-9875-01',
    quantity: 1,
    expiresOn: '2027-04',
    protocolDrugNames: ['Amiodarone'],
  },
  {
    id: 'amiodarone-150-b',
    drug: 'Amiodarone HCl',
    description: '150 mg / 3 mL',
    lot: '25052641',
    ndc: '0143-9875-01',
    quantity: 1,
    expiresOn: '2027-10',
    protocolDrugNames: ['Amiodarone'],
  },
  {
    id: 'amiodarone-900',
    drug: 'Amiodarone HCl',
    description: '900 mg / 18 mL',
    lot: '3252148',
    ndc: '67457-153-18',
    quantity: 1,
    expiresOn: '2027-08',
    protocolDrugNames: ['Amiodarone'],
  },
  {
    id: 'aspirin',
    drug: 'Aspirin',
    description: '81 mg chewable tablets ×36',
    lot: '6GE1743',
    ndc: '70677-1134-01',
    quantity: 1,
    expiresOn: '2029-04',
    // Arrived 2026-11-09 (Young inv 3747995), replacing the expired 325 mg bottle.
    protocolDrugNames: ['Aspirin'],
  },
  {
    id: 'atropine-1ml',
    drug: 'Atropine Sulfate Injection',
    description: '1 mg/mL',
    lot: 'A250596',
    ndc: '70069-641-01',
    quantity: 3,
    mgPerUnit: 1,
    expiresOn: '2027-11',
    // Two arrived 2026-11-09 (Young inv 3748160), replacing two expired vials
    // (lot A240543); a third from the same lot arrived 2026-11-12 (order 2000018004).
    protocolDrugNames: ['Atropine'],
  },
  {
    id: 'atropine-10ml',
    drug: 'Atropine Sulfate Injection',
    description: '1 mg / 10 mL',
    lot: 'A25178',
    ndc: '64253-400-30',
    quantity: 1,
    mgPerUnit: 1,
    expiresOn: '2027-02',
    protocolDrugNames: ['Atropine'],
  },
  {
    id: 'dexamethasone',
    drug: 'Dexamethasone Sodium Phosphate',
    description: '4 mg/mL injection',
    lot: 'H25060',
    ndc: '0641-6145-01',
    quantity: 1,
    mgPerUnit: 4,
    expiresOn: '2027-08',
    protocolDrugNames: ['Dexamethasone'],
  },
  {
    id: 'diphenhydramine',
    drug: 'Diphenhydramine HCl',
    description: '50 mg/mL injection, 1 mL vial',
    lot: 'E109A012',
    ndc: '23155-264-31',
    quantity: 2,
    expiresOn: '2028-02',
    // Arrived 2026-11-09 (Young inv 3747995), replacing two expired vials.
    protocolDrugNames: ['Diphenhydramine'],
  },
  {
    id: 'ephedrine',
    drug: 'Ephedrine Sulfate Injection',
    description: '50 mg/mL',
    lot: 'AP250183B',
    ndc: '16714-037-01',
    quantity: 1,
    expiresOn: '2027-04',
    protocolDrugNames: ['Ephedrine'],
  },
  {
    id: 'ephedrine-b',
    drug: 'Ephedrine Sulfate Injection',
    description: '50 mg/mL, 1 mL single-dose vial',
    lot: '3EP26001A',
    ndc: '55150-373-01',
    quantity: 1,
    expiresOn: '2028-04',
    // Arrived 2026-11-12 (Young order 2000018004).
    protocolDrugNames: ['Ephedrine'],
  },
  {
    id: 'epi-vial',
    drug: 'Epinephrine Injection',
    description: '1 mg/mL single-use ampule',
    lot: '251561',
    ndc: '54288-103-01',
    quantity: 3,
    expiresOn: '2027-02',
    protocolDrugNames: ['Epinephrine', 'Push-dose Epinephrine'],
  },
  {
    id: 'epi-vial-b',
    drug: 'Epinephrine Injection',
    description: '1 mg/mL single-use ampule',
    lot: '260625A',
    ndc: '54288-103-01',
    quantity: 3,
    expiresOn: '2028-01',
    // Arrived 2026-11-12 (Young order 2000018004).
    protocolDrugNames: ['Epinephrine', 'Push-dose Epinephrine'],
  },
  {
    id: 'flumazenil-a',
    drug: 'Flumazenil Injection',
    description: '0.5 mg / 5 mL',
    lot: '24021511',
    ndc: '0143-9784-01',
    quantity: 1,
    mgPerUnit: 0.5,
    expiresOn: '2027-07',
    protocolDrugNames: ['Flumazenil'],
  },
  {
    id: 'flumazenil-b',
    drug: 'Flumazenil Injection',
    description: '0.5 mg / 5 mL',
    lot: '25430221',
    ndc: '0143-9784-01',
    quantity: 2,
    mgPerUnit: 0.5,
    expiresOn: '2028-05',
    protocolDrugNames: ['Flumazenil'],
  },
  {
    id: 'hydralazine',
    drug: 'Hydralazine HCl Injection',
    description: '20 mg/mL',
    lot: '3HH25011A',
    ndc: '55150-400-01',
    quantity: 1,
    expiresOn: '2027-06',
    protocolDrugNames: ['Hydralazine'],
  },
  {
    id: 'labetalol',
    drug: 'Labetalol HCl Injection',
    description: '200 mg / 40 mL (5 mg/mL)',
    lot: 'A0740039',
    ndc: '83301-0059-1',
    quantity: 1,
    expiresOn: '2027-12',
    protocolDrugNames: ['Labetalol'],
  },
  {
    id: 'lidocaine-1pct',
    drug: 'Lidocaine HCl 1%',
    description: '200 mg / 20 mL — infiltration / nerve block',
    lot: '3LC25033A',
    ndc: '55150-252-20',
    quantity: 1,
    expiresOn: '2028-02',
    // Owner/purchasing note (kept out of the screen): Not used by any protocol — let expire and do not reorder
    notes: 'Infiltration only, never for cardiac use',
  },
  {
    id: 'lidocaine-2pct',
    drug: 'Lidocaine HCl 2%',
    description: '100 mg / 5 mL — infiltration / nerve block',
    lot: '25430811',
    ndc: '0143-9594-01',
    quantity: 2,
    expiresOn: '2028-05',
    // Owner/purchasing note (kept out of the screen): Not used by any protocol — let expire and do not reorder
    notes: 'Infiltration only, never for cardiac use',
  },
  {
    id: 'lidocaine-cardiac',
    drug: 'Lidocaine HCl 2% IV',
    description: '100 mg / 5 mL — cardiac arrhythmias',
    lot: '6133763',
    ndc: '63323-208-01',
    quantity: 25,
    expiresOn: '2027-12',
    protocolDrugNames: ['Cardiac Lidocaine'],
  },
  {
    id: 'naloxone-vial',
    drug: 'Naloxone HCl Injection',
    description: '0.4 mg/mL',
    lot: '305756',
    ndc: '36000-308-01',
    quantity: 2,
    mgPerUnit: 0.4,
    expiresOn: '2027-03',
    // Owner/purchasing note (kept out of the screen): 2 vials per owner (Nov 2026); only lot 305756 photographed — confirm the second vial's lot/exp
    protocolDrugNames: ['Naloxone'],
  },
  {
    id: 'naloxone-vial-b',
    drug: 'Naloxone HCl Injection',
    description: '0.4 mg/mL, 1 mL single-dose vial',
    lot: '306025',
    ndc: '36000-308-01',
    quantity: 2,
    mgPerUnit: 0.4,
    expiresOn: '2027-11',
    // Arrived 2026-11-12 (Young order 2000018004).
    protocolDrugNames: ['Naloxone'],
  },
  {
    id: 'phenylephrine',
    drug: 'Phenylephrine HCl Injection',
    description: '10 mg/mL, 1 mL single-dose vial — must be diluted',
    lot: '90001426',
    ndc: '70069-801-01',
    quantity: 1,
    expiresOn: '2027-08',
    // Arrived 2026-11-12 (Young order 2000018004). First stock of this drug: it leaves the protocol gap list.
    protocolDrugNames: ['Phenylephrine'],
  },
  {
    id: 'nitroglycerin',
    drug: 'Nitroglycerin Sublingual Tablets',
    description: '0.4 mg — bottle of 25',
    lot: '51982GA1',
    ndc: '72888-139-32',
    quantity: 1,
    mgPerUnit: 10,
    expiresOn: '2027-09',
    protocolDrugNames: ['Nitroglycerin'],
  },
  {
    id: 'ondansetron',
    drug: 'Ondansetron Injection',
    description: '4 mg / 2 mL',
    lot: 'G1420196',
    ndc: '72266-123-01',
    quantity: 1,
    expiresOn: '2027-02',
    // Owner/purchasing note (kept out of the screen): Not being replaced — the sedation-cart 20 mL vial covers emergencies
    notes: 'For emergencies, use the sedation-cart 20 mL vial',
    protocolDrugNames: ['Ondansetron'],
  },
  {
    id: 'ventolin',
    drug: 'Ventolin HFA (albuterol)',
    description: '90 mcg/actuation — 60 metered inhalations',
    lot: 'X58K',
    ndc: '0173-0682-24',
    quantity: 1,
    expiresOn: '2027-12',
    protocolDrugNames: ['Albuterol'],
  },
  {
    id: 'succinylcholine',
    drug: 'Succinylcholine',
    description: '20 mg/mL — KEEP REFRIGERATED',
    lot: 'AS1250127A',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-02',
    notes: 'Red cap (Camber/Aspiro). Refrigerated; once out of the fridge, use within 14 days',
    protocolDrugNames: ['Succinylcholine'],
  },
  {
    id: 'succinylcholine-b',
    drug: 'Succinylcholine',
    description: '200 mg/10 mL (20 mg/mL) multi-dose vial — KEEP REFRIGERATED',
    lot: 'AS1250419A',
    ndc: '31722-981-10',
    quantity: 1,
    expiresOn: '2027-08',
    // Arrived 2026-11-10 (Young order 2000018004, cold shipment).
    notes: 'Red cap (Camber/Aspiro). Refrigerated; once out of the fridge, use within 14 days',
    protocolDrugNames: ['Succinylcholine'],
  },
  {
    id: 'd50w',
    drug: 'Dextrose 50% (D50W)',
    description: '0.5 g/mL, 50 mL single-dose vial',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    onOrder: { sku: 'DEXT5050S-E', substitution: '50 mL prefilled syringe' },
    // Owner/purchasing note (kept out of the screen): Vial backordered at Young (Nov 2026); the prefilled syringe is on order 2000018004 (placed 2026-11-09), still processing on 2026-11-13.
    protocolDrugNames: ['D50W'],
  },
  {
    // Replaces the two 12 mg/4 mL vials as they expire (Nov/Dec 2026):
    // a 12 mg protocol dose is two of these.
    id: 'adenosine-6-order',
    drug: 'Adenosine Injection',
    description: '6 mg / 2 mL',
    lot: 'A4640039',
    ndc: '25021-318-02',
    quantity: 2,
    mgPerUnit: 6,
    expiresOn: '2027-11',
    // Arrived 2026-11-09 (Young inv 3747995).
    protocolDrugNames: ['Adenosine'],
  },
  {
    id: 'solu-medrol',
    drug: 'Solu-Medrol (methylprednisolone)',
    description: '125 mg / 2 mL Act-O-Vial',
    lot: 'RA5974',
    ndc: '0009-0047-25',
    quantity: 1,
    expiresOn: '2029-01',
    // Arrived 2026-11-09 (Young inv 3747995).
    protocolDrugNames: ['Methylprednisolone (Solu-Medrol)'],
  },
  // Sedation cart (the safe), read from the packaging 2026-10 and counted
  // by the DA 2026-11. Quantity is vials for injectables, tablets for the
  // oral bottles.
  {
    id: 'midazolam-10ml',
    drug: 'Midazolam Injection',
    description: '5 mg/mL — 10 mL multiple-dose vial',
    lot: 'G1880032',
    ndc: '23155-601-42',
    quantity: 8,
    expiresOn: '2028-05',
    category: 'sedation',
    notes: '7 sealed + 1 in use (counted Nov 2026)',
    protocolDrugNames: ['Midazolam'],
  },
  {
    id: 'fentanyl-2ml',
    drug: 'Fentanyl Citrate Injection',
    description: '50 mcg/mL — 2 mL single-dose vial',
    lot: 'L25067',
    ndc: '0641-6027-25',
    quantity: 22,
    expiresOn: '2028-11',
    category: 'sedation',
    notes: '21 sealed + 1 in use (counted Nov 2026)',
    protocolDrugNames: ['Fentanyl'],
  },
  {
    id: 'fentanyl-50ml',
    drug: 'Fentanyl Citrate Injection',
    description: '50 mcg/mL — 50 mL single-dose vial',
    lot: 'K25113',
    ndc: '0641-6030-01',
    quantity: 1,
    expiresOn: '2028-10',
    category: 'sedation',
    notes: 'Sealed (Nov 2026)',
    protocolDrugNames: ['Fentanyl'],
  },
  {
    // Distinct from the crash-cart ondansetron row: the owner keeps one in
    // each cart (part of the fentanyl protocol here).
    id: 'ondansetron-20ml',
    drug: 'Ondansetron Injection',
    description: '2 mg/mL — 20 mL multiple-dose vial',
    lot: 'G1830058',
    ndc: '72266-124-01',
    quantity: 1,
    expiresOn: '2028-02',
    category: 'sedation',
    protocolDrugNames: ['Ondansetron'],
  },
  {
    id: 'triazolam-025',
    drug: 'Triazolam Tablets',
    description: '0.25 mg tablets — bottle of 100',
    lot: 'MA04039A',
    ndc: '70710-1289-1',
    quantity: 88,
    expiresOn: '2027-08',
    category: 'sedation',
  },
  {
    id: 'lorazepam-2',
    drug: 'Lorazepam Tablets',
    description: '2 mg tablets — bottle of 100',
    lot: '100071801',
    ndc: '0093-3427-01',
    quantity: 100,
    expiresOn: '2027-04',
    category: 'sedation',
    notes: 'Sealed bottle (Nov 2026)',
  },
  {
    id: 'diazepam-5',
    drug: 'Diazepam Tablets',
    description: '5 mg tablets — bottle of 100',
    lot: '100073178',
    ndc: '0172-3926-60',
    quantity: 99,
    expiresOn: '2027-05',
    category: 'sedation',
  },
  {
    // The label prints its values one row low (serial on the EXP line);
    // lot and expiry here are the values that belong to those fields.
    id: 'hydroxyzine-50',
    drug: 'Hydroxyzine HCl Tablets',
    description: '50 mg tablets — bottle of 100',
    lot: '120166',
    ndc: '16714-083-10',
    quantity: 98,
    expiresOn: '2028-04',
    category: 'sedation',
  },
  {
    id: 'aed-pads-adult',
    drug: 'Defibtech Defibrillation Pads',
    description: 'Adult AED electrode pads',
    lot: 'D050225-08',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-11-30',
    category: 'equipment',
  },
  {
    id: 'aed-pads-pediatric',
    drug: 'Defibtech Defibrillation Pads',
    description: 'Pediatric AED electrode pads',
    lot: 'D022825-09',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-08-31',
    category: 'equipment',
    // Owner/purchasing note (kept out of the screen): Adults only (no pediatric sedation): keep until expiry, do not reorder
    notes: 'Pediatric size: not used (adults only)',
  },
  {
    id: 'aed-battery',
    drug: 'Defibtech Battery Pack',
    description: 'AED battery — DBP-1400 non-rechargeable',
    lot: 'SN 211175072',
    ndc: '',
    quantity: 1,
    expiresOn: '2030-12-31',
    category: 'equipment',
  },
  // Airway, O₂ and IV supplies, read from the packaging 2026-11.
  {
    id: 'bvm-adult',
    drug: 'Ambu SPUR II Resuscitator',
    description: 'Adult bag-valve mask (>30 kg)',
    lot: '1001167791',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-04-11',
    category: 'equipment',
  },
  {
    id: 'ett-5',
    drug: 'Curaplex Endotracheal Tube',
    description: '5.0 mm cuffed, with stylette',
    lot: '1013060',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-08-24',
    category: 'equipment',
  },
  {
    id: 'ett-6',
    drug: 'Curaplex Endotracheal Tube',
    description: '6.0 mm cuffed, with stylette',
    lot: '1013060',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-08-24',
    category: 'equipment',
  },
  {
    id: 'ett-7',
    drug: 'Curaplex Endotracheal Tube',
    description: '7.0 mm cuffed, with stylette',
    lot: '1013204',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-10-12',
    category: 'equipment',
  },
  // Owner (Nov 2026): the King and the LMAs are replaced by i-gels (sizes 3, 4, 5) as
  // they expire; the i-gel needs no cuff syringe. Protocols change only when they arrive.
  {
    id: 'king-lts-d-4',
    drug: 'King LTS-D Airway',
    description: 'Size 4 (5–6 ft) supraglottic airway',
    lot: 'JUL24-07',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-07-01',
    category: 'equipment',
    protocolIds: ['king_lt'],
    notes: 'Replace with an i-gel when it expires',
  },
  {
    id: 'lma-3',
    drug: 'LarySeal Clear Laryngeal Mask Airway',
    description: 'Size 3 (30–50 kg) — cuff 20 mL',
    lot: '231201164',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-11-01',
    category: 'equipment',
    protocolIds: ['lma'],
    notes: 'Replace with an i-gel size 3 (30–60 kg) when it expires',
  },
  {
    id: 'lma-4',
    drug: 'LarySeal Clear Laryngeal Mask Airway',
    description: 'Size 4 (50–70 kg) — cuff 30 mL',
    lot: '240802933',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-07-01',
    category: 'equipment',
    protocolIds: ['lma'],
    notes: 'Replace with an i-gel size 4 (50–90 kg) when it expires',
  },
  {
    id: 'lma-5',
    drug: 'LarySeal Clear Laryngeal Mask Airway',
    description: 'Size 5 (70–100 kg) — cuff 40 mL',
    lot: '241001993',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-09-01',
    category: 'equipment',
    protocolIds: ['lma'],
    notes: 'Replace with an i-gel size 5 (90+ kg) when it expires',
  },
  {
    id: 'laryseal-inflator',
    drug: 'LarySeal Cuff Inflator',
    description: 'Colour-coded 50 mL cuff syringe',
    lot: '231103838',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-10-01',
    category: 'equipment',
    protocolIds: ['lma'],
    notes: 'Do not reorder: the i-gels that replace the LMAs have no cuff',
  },
  {
    id: 'berman-airways',
    drug: 'Curaplex Berman Oral Airway Kit',
    description: 'Sizes 00, 1, 3, 4, 5, 6',
    lot: 'ASM0035900',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-11-29',
    category: 'equipment',
  },
  {
    id: 'nrb-adult',
    drug: 'Curaplex Non-Rebreather Mask',
    description: 'Adult, 7 ft tubing + reservoir',
    lot: '1012868',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-06-07',
    category: 'equipment',
  },
  {
    id: 'nrb-pediatric',
    drug: 'Hudson RCI Non-Rebreather Mask',
    description: 'Pediatric, 7 ft tubing',
    lot: '25A0A473',
    ndc: '',
    quantity: 1,
    expiresOn: '2030-01-13',
    category: 'equipment',
    // Owner/purchasing note (kept out of the screen): Adults only (no pediatric sedation): keep until expiry, do not reorder
    notes: 'Pediatric size: not used (adults only)',
  },
  {
    id: 'cannula-pediatric',
    drug: 'Curaplex Nasal Cannula',
    description: 'Pediatric, 7 ft tubing',
    lot: '1012502',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Adults only (no pediatric sedation): keep until expiry, do not reorder. Everyday sedation supply — stock tracked, expiry not
    notes: 'Pediatric size: not used (adults only)',
  },
  {
    id: 'iv-catheter-22',
    drug: 'BD Insyte Autoguard IV Catheter',
    description: '22 G × 1.00 in',
    lot: '4282305',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-09-30',
    category: 'equipment',
  },
  {
    id: 'iv-admin-set',
    drug: 'Exelint IV Administration Set',
    description: '15 drop/mL, Y-site, 78 in',
    lot: '240304',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-02-04',
    category: 'equipment',
  },
  {
    id: 'iv-extension',
    drug: 'Vygon Microbore Extension Set',
    description: '7 in, luer lock, slide clamp',
    lot: '240225BA',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-02-24',
    category: 'equipment',
  },
  {
    id: 'd5w-1000',
    drug: '5% Dextrose Injection (D5W)',
    description: '1000 mL bag',
    lot: 'Y490603',
    ndc: '0338-0017-04',
    quantity: 1,
    expiresOn: '2027-10',
    category: 'equipment',
    notes: 'IV carrier fluid — not a substitute for D50W in hypoglycemia',
  },
  {
    id: 'lancets',
    drug: 'Accu-Chek Softclix Lancets',
    description: 'Box of 100',
    lot: '10825038',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-02-28',
    category: 'equipment',
  },
  {
    id: 'suction-pump-manual',
    drug: 'Medsource Manual Suction Pump',
    description: 'Hand-powered, with canister + tubing (MS-001PMP)',
    lot: '1011479',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-12-17',
    category: 'equipment',
  },
  {
    id: 'test-strips',
    drug: 'Accu-Chek Guide Test Strips',
    description: 'Vial of 50',
    lot: '105969',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-04-26',
    category: 'equipment',
  },
  {
    id: 'yankauer',
    drug: 'Yankauer Suction Instrument',
    description: 'Bulb tip, control vent',
    lot: '202511141',
    ndc: '',
    quantity: 1,
    expiresOn: '2030-11-13',
    category: 'equipment',
  },
  {
    id: 'suction-tubing',
    drug: 'ConMed Suction Connecting Tubing',
    description: '6 ft, 1/4 in I.D.',
    lot: '202508056',
    ndc: '',
    quantity: 1,
    expiresOn: '2030-08-04',
    category: 'equipment',
  },
  {
    id: 'saline-500',
    drug: '0.9% Sodium Chloride Injection (NS)',
    description: '500 mL bag — IV grade',
    lot: 'Y489546',
    ndc: '0338-0049-03',
    quantity: 1,
    expiresOn: '2027-07',
    category: 'equipment',
  },
  {
    id: 'syringe-60',
    drug: 'Terumo 60 mL Syringe',
    description: 'Luer-lock, no needle — King LTS-D cuff (50–70 mL)',
    lot: '230503H',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-04-30',
    category: 'equipment',
    protocolIds: ['king_lt'],
    notes: 'Do not reorder for the King: the i-gel that replaces it has no cuff',
  },
  {
    id: 'cannula-adult',
    drug: 'Dynarex Nasal Oxygen Cannula',
    description: 'Adult, cushion tip, 7 ft tubing',
    lot: '57609',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Everyday sedation supply — stock tracked, expiry not
  },
  {
    id: 'syringe-3ml-25g',
    drug: '3 mL Syringe with 25 G × 5/8 in Needle',
    description:
      'Luer-lock, needle attached — every 3 ml emergency draw, and IM epinephrine — Box of 100',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Everyday sedation supply — stock tracked, expiry not. The one needle for the whole kit: draw and give with it. IM epinephrine: auto-injector length, push firmly into the outer thigh
    notes:
      'One needle for the whole kit: draw and give with it. IM epinephrine: push firmly into the outer thigh',
  },
  {
    id: 'syringe-1ml-25g',
    drug: '1 mL Syringe with 25 G × 5/8 in Needle',
    description: 'Luer-lock, needle attached — midazolam only (orange tape) — Box of 100',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Everyday sedation supply — stock tracked, expiry not
  },
  {
    // The third syringe of the kit plan. Nine protocol callouts name it:
    // every MIX FIRST recipe, and labetalol and cardiac lidocaine. Amiodarone
    // moved to the 3 ml syringe, a whole vial each (owner, Nov 2026).
    id: 'syringe-10ml',
    drug: 'BD 10 mL Syringe',
    description: 'Luer-Lok tip, no needle — every mix, and every draw over 3 ml — Box of 200',
    lot: '6282960',
    ndc: '',
    quantity: 1,
    expiresOn: '2031-09-30',
    category: 'equipment',
    // Owner/purchasing note (kept out of the screen): BD REF 302995, box of 200, read from the owner's photo of the box label (2026-12-08). Dated now, like the 60 mL syringe, so it warns before it lapses
  },
  {
    id: 'cric-kit',
    drug: 'Chinook TMM-CR Cricothyrotomy Kit',
    description: 'Cuffed 6.0 trach tube, Kelly, #10 scalpel, 10 mL syringe, tracheal hook',
    lot: '96121125',
    ndc: '',
    quantity: 1,
    expiresOn: '2028-10-13',
    category: 'equipment',
  },
  {
    id: 'bvm-pediatric',
    drug: 'Ambu SPUR II Resuscitator',
    description: 'Pediatric bag-valve mask',
    lot: '1000639825',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): No expiry printed on the bag (looked at the Dec 17, 2026 training). Adults only (no pediatric sedation): keep, do not reorder
    notes: 'Pediatric size: not used (adults only)',
  },
  {
    id: 'o2-mask-adult',
    drug: 'Dynarex Oxygen Mask',
    description: 'Adult medium-concentration, 7 ft tubing',
    lot: '57611',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Not reordered — the adult non-rebreather replaces it
    notes: 'Use the adult non-rebreather instead',
  },
  {
    id: 'suction-catheters',
    drug: 'Cardinal Health Suction Catheter',
    description: 'Argyle 6 Fr graduated, chimney valve (REF 30688)',
    lot: '2233310564',
    ndc: '',
    quantity: 2,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  // Required by Florida 64B5-14.009 (Aug 2026); listed before the DA's
  // photos arrive so the kit is complete.
  {
    id: 'npa-6',
    drug: 'Nasopharyngeal Airway',
    description: 'NasoSafe 6.0 mm (28 Fr), REF 038-95-006U',
    lot: '25100175',
    ndc: '',
    quantity: 1,
    // The pouch prints a full date, the 1st of the month; kept to the day so
    // the row never reads usable past the label.
    expiresOn: '2030-09-01',
    category: 'equipment',
    protocolIds: ['npa'],
    // Arrived 2026-11-12 (Young order 2000018004). Owner/purchasing note (kept out of the screen): no lubricant was on this order.
  },
  {
    id: 'npa-75',
    drug: 'Nasopharyngeal Airway',
    description: 'NasoSafe 7.5 mm (32 Fr), REF 038-95-075U',
    lot: '250601223',
    ndc: '',
    quantity: 1,
    expiresOn: '2030-05-01',
    category: 'equipment',
    protocolIds: ['npa'],
    // Lot and date confirmed on the pouch (photo, 2026-11-16); they match Young inv 3749491 (2026-11-10).
  },
  {
    id: 'npa-8',
    drug: 'Nasopharyngeal Airway',
    description: 'NasoSafe 8.0 mm (34 Fr), REF 038-95-008U',
    lot: '240700320',
    ndc: '',
    quantity: 1,
    expiresOn: '2029-06-01',
    category: 'equipment',
    protocolIds: ['npa'],
    // Arrived 2026-11-12 (Young order 2000018004).
  },
  {
    // The NPA, LMA and King pages each say to lubricate it before it goes in.
    id: 'lubricating-jelly',
    drug: 'SionBiotext Sterile Lubricating Jelly',
    description: 'Tube, 113 g (4 oz) — for the NPA, LMA and King',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-06-22',
    category: 'equipment',
    protocolIds: ['npa', 'lma', 'king_lt'],
    // Owner/purchasing note (kept out of the screen): On hand (photos of the box, 2026-12-09). The expiry is read from the seller's sticker on the box ("Exp: 06-22-2027"); the maker's own lot label sits under that sticker, so the lot is not on file
  },
  {
    id: 'o2-cylinder',
    drug: 'Oxygen Cylinder (portable)',
    description: 'Positive-pressure O₂ backup',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Cylinders are exchanged often, so the hydro-test date is not tracked (owner, Dec 2026). Checked full at the Dec 17, 2026 training
    notes: 'Must read full. Check the gauge once a month',
  },
  {
    id: 'laryngoscope',
    drug: 'SunMed Standard Laryngoscope',
    description: 'Handle with MAC 4 blade',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Keep spare batteries and a spare bulb with it (Florida 64B5-14.009)
    notes: 'Spare batteries and bulb are kept with it',
  },
  {
    id: 'laryngoscope-spares',
    drug: 'Laryngoscope Spare Batteries and Bulbs',
    description: 'Spare bulbs for the SunMed blade + batteries for the handle',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    awaitingPhoto: true,
    // Owner/purchasing note (kept out of the screen): Required by Florida 64B5-14.009(4)(b) — order bulbs, confirm batteries
  },
  {
    id: 'magill-forceps',
    drug: 'Magill Forceps',
    description: 'Foreign-body / intubation forceps',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'precordial-stethoscope',
    drug: 'Backup Precordial Stethoscope',
    description: 'Chest-mounted bell for heart rate and ventilation (11-400-00)',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'thermometer',
    drug: 'Thermometer',
    description: 'Patient thermometer',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'backup-light',
    drug: 'Backup Lighting',
    description: 'Battery light for power failure',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'patient-scale',
    drug: 'Patient Scale',
    description: 'To weigh patients',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    // Not stock: the yearly team training Florida 64B5-14.009(6) requires.
    // Listed here so its due date reaches the same banner and To do card as
    // an expiring drug. Owner (Nov 2026): last held 2026-03-13.
    id: 'training-annual',
    drug: 'Emergency Training (yearly)',
    description: 'Team training on the 16 Florida emergencies — last held Mar 13, 2026',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-03-13',
    category: 'equipment',
    notes:
      'Due again by Mar 13, 2027. Keep the signed record: date, time, length, topics and names',
  },
  {
    // Every emergency protocol re-checked against the highest current
    // evidence, once a year (owner, Nov 2026). Listed here, like the training,
    // so the due date reaches every tablet whatever computer the code is
    // worked on. CLAUDE.md, "Yearly evidence review", says how.
    id: 'evidence-review-annual',
    drug: 'Protocol Evidence Review (yearly)',
    description:
      'Every emergency protocol checked against the current guidelines — last done Nov 17, 2026',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '2027-11-17',
    category: 'equipment',
    notes: 'Due again by Nov 17, 2027: re-check every protocol against the newest guidelines',
  },
  {
    id: 'cpr-board',
    drug: 'CPR Board',
    description: 'Or a CPR-rated operating chair',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'face-masks',
    drug: 'Full Face Masks',
    description: 'For the bag-valve masks, adult and pediatric',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    notes: 'Come attached to the Ambu SPUR II bag-valve masks (adult and toddler)',
  },
  {
    id: 'capno-cannulas',
    drug: 'Capnography Sampling Cannulas',
    description: 'EtCO₂ nasal sampling line for the Edan X10 — one per case',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Everyday sedation supply — stock tracked, expiry not
  },
  {
    id: 'ekg-electrodes',
    drug: 'EKG Electrodes',
    description: 'For the Edan X10 monitor',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Everyday sedation supply — stock tracked, expiry not
  },
  {
    id: 'edan-x10',
    drug: 'Edan X10 Patient Monitor',
    description: 'EKG, SpO₂, NIBP and capnography (EtCO₂); made 2024-12-16',
    lot: 'SN 261590-M24C13490019',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
    // Owner/purchasing note (kept out of the screen): Service/inspection date: ask Sedation Resource (800-753-6376)
  },
  {
    id: 'nitrous-flowmeter',
    drug: 'Porter MXR Nitrous/O₂ Flowmeter',
    description: 'N₂O / O₂ delivery with cylinders',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
  {
    id: 'glucometer',
    drug: 'Accu-Chek Guide Meter',
    description: 'Uses the Accu-Chek Guide strips and Softclix lancets',
    lot: '',
    ndc: '',
    quantity: 1,
    expiresOn: '',
    category: 'equipment',
    noExpiry: true,
  },
];
