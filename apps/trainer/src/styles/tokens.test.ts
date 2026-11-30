import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import type { Look } from '@/engine/types';

/**
 * An undefined `var(--whatever)` resolves to nothing and fails silently:
 * format, typecheck, the other tests and the build all stay green while a
 * screen loses its colour or its spacing. The clinical app has had this
 * check for its own files; the simulator borrows the same tokens and had
 * none (found Nov 2026, when it was clean).
 */

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const REPO = resolve(process.cwd(), '../..');
/**
 * The simulator, the primitives it borrows, and the engine that hands both
 * apps a syringe's colour. Never the clinical app's own stylesheets: the
 * simulator does not load them, so a name declared only there is not one it
 * can use.
 */
const files = ['apps/trainer/src', 'packages/ui/src', 'packages/clinical/src']
  .flatMap((dir) => walk(resolve(REPO, dir)))
  .filter((p) => /\.(vue|css|ts)$/.test(p) && !p.endsWith('.test.ts'))
  .map((path) => ({ path: relative(REPO, path), text: readFileSync(path, 'utf8') }));

/** `--name:` in a stylesheet, or `'--name':` in an inline style object. */
const DECLARED = /(?:^|[\s{;'"])(--[a-zA-Z0-9-]*[a-zA-Z0-9])['"]?\s*:/gm;
/** `var(--name`, but not a name built at run time (`var(--skin-${tone})`). */
const USED = /var\(\s*(--[a-zA-Z0-9-]*[a-zA-Z0-9])(?![\w-]|\$\{)/g;

const declared = new Set(files.flatMap((f) => [...f.text.matchAll(DECLARED)].map((m) => m[1])));

describe('CSS custom properties in the simulator', () => {
  it('found the stylesheets it guards', () => {
    expect(files.some((f) => f.path.endsWith('packages/ui/src/styles/tokens.css'))).toBe(true);
    expect(files.some((f) => f.path.endsWith('apps/trainer/src/styles/trainer.css'))).toBe(true);
    expect(files.some((f) => f.path.startsWith('apps/mobile/'))).toBe(false);
  });

  it('every var() names a property that is declared somewhere', () => {
    const undefinedUses = files.flatMap((f) =>
      [...f.text.matchAll(USED)]
        .map((m) => m[1]!)
        .filter((name) => !declared.has(name))
        .map((name) => `${f.path}: ${name}`),
    );
    expect(undefinedUses).toEqual([]);
  });

  it('would catch a made-up name', () => {
    const text = '.x { color: var(--sunken); background: var(--train); }';
    const used = [...text.matchAll(USED)].map((m) => m[1]);
    expect(used.filter((n) => !declared.has(n))).toEqual(['--sunken']);
  });

  /**
   * The patient's colour is the one name built at run time
   * (`var(--skin-${look.color})`), which the check above cannot follow. A
   * colour added to the type and not to the stylesheet fails here, and in the
   * typecheck when this list is not given it.
   */
  it('has a skin tone declared for every colour a patient can be', () => {
    const colours: Record<Look['color'], true> = {
      pink: true,
      pale: true,
      flushed: true,
      dusky: true,
      grey: true,
    };
    for (const colour of Object.keys(colours)) {
      expect(declared.has(`--skin-${colour}`), `--skin-${colour}`).toBe(true);
    }
    const built = files.filter((f) => f.text.includes('var(--skin-${'));
    expect(built.map((f) => f.path)).toEqual(['apps/trainer/src/components/PatientFigure.vue']);
  });
});
