import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { labelKinds } from '@loomtiq/contracts';
import { renderZpl, type LabelElement, type LabelTemplate } from '@loomtiq/print';
import { labellingPackTopics } from '../pack/label-templates-topic';

const packFolder = join(__dirname, '../../../packs/industry/apparel');

function readTopic(fileName: string): unknown {
  return JSON.parse(readFileSync(join(packFolder, 'labelling', fileName), 'utf8'));
}

const { templates } = labellingPackTopics['label-templates'].parse(
  readTopic('label-templates.json'),
);
const { reasons } = labellingPackTopics['label-reprint-reasons'].parse(
  readTopic('label-reprint-reasons.json'),
);
const words: Record<string, string> = JSON.parse(
  readFileSync(join(packFolder, 'i18n/en.json'), 'utf8'),
);

const DPI = 203;
const sampleCode = 'WH1-A-01-02-03';

function extentMm(element: LabelElement): { right: number; bottom: number } {
  const x = Number(element.xMm);
  const y = Number(element.yMm);
  switch (element.type) {
    case 'text':
      return { right: x, bottom: y + Number(element.sizeMm) };
    case 'qr':
      return { right: x + Number(element.sizeMm), bottom: y + Number(element.sizeMm) };
    case 'code128':
    case 'line':
      return { right: x + Number(element.widthMm), bottom: y + Number(element.heightMm) };
  }
}

function fitsTemplate(template: LabelTemplate): boolean {
  return template.elements.every((element) => {
    const { right, bottom } = extentMm(element);
    return right <= Number(template.widthMm) && bottom <= Number(template.heightMm);
  });
}

describe('apparel label pack', () => {
  it('#919 TC1 has a layout for each of the five label kinds', () => {
    const listed = templates.map((entry) => `${entry.kind}:${entry.handlingUnitTypeKey ?? ''}`);
    expect(listed.sort()).toEqual(
      ['bin:', 'pallet:', 'unit_end:', 'unit_face:carton', 'unit_face:roll'].sort(),
    );
    expect(new Set(templates.map((entry) => entry.kind))).toEqual(new Set(labelKinds));
  });

  it('#919 TC1 gives each reprint reason words in the pack catalogue', () => {
    expect(reasons.map((reason) => reason.code)).toEqual([
      'label_missing',
      'label_damaged',
      'label_unreadable',
      'wrong_label',
    ]);
    reasons.forEach((reason) => expect(words[reason.messageKey]).toBeTruthy());
  });

  it.each(
    templates.map((entry) => [`${entry.kind} ${entry.handlingUnitTypeKey ?? 'any type'}`, entry]),
  )('#919 TC2 renders %s inside its size', (_name, entry) => {
    const { template } = entry;
    const isTall = entry.kind === 'unit_face' || entry.kind === 'pallet';
    expect([template.widthMm, template.heightMm]).toEqual(isTall ? ['100', '150'] : ['100', '50']);
    expect(fitsTemplate(template)).toBe(true);
    expect(renderZpl(template, { code: sampleCode }, { dpi: DPI, copies: 1 })).toContain('^BC');
  });
});
