import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_EDITION, type Edition } from './edition';

export interface PackEdit {
  /** The path inside the pack, such as `quality/standards.json`. */
  readonly file: string;
  readonly was: string;
  readonly now: string;
}

/** A copy of the apparel pack with each `was` replaced by its `now`. The caller removes the folder. */
export function editedApparelPack(edits: readonly PackEdit[]): string {
  const packRoot = mkdtempSync(join(tmpdir(), 'edited-pack-'));
  cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
  for (const { file, was, now } of edits) {
    const filePath = join(packRoot, file);
    const text = readFileSync(filePath, 'utf8');
    if (!text.includes(was)) {
      throw new Error(`The pack file ${file} has no ${was} to replace.`);
    }
    writeFileSync(filePath, text.replace(was, now));
  }
  return packRoot;
}

/** The apparel edition over a copy of its pack in another folder. */
export function apparelEditionAt(root: string): Edition {
  return { industry: { id: 'apparel', root }, countries: [] };
}

/** Links the width the inspector measures, in inches, to an attribute. */
export function widthLinkedTo(attributeCode: string): PackEdit {
  return {
    file: 'quality/standards.json',
    was: '"code": "cuttable_width",',
    now: `"code": "cuttable_width", "attributeCode": "${attributeCode}",`,
  };
}
