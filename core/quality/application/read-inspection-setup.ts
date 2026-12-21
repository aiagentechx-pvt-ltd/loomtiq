import { inspectionSetupSchema, type InspectionSetup } from '@loomtiq/contracts';
import type { QualityPorts } from './ports';

/**
 * The standards and the defect catalogue the host serves, with the pack's words resolved. A host
 * without a `standards` port is a wiring mistake and is named; without a `defectCatalogue` port the
 * catalogue lists are empty.
 */
export function readInspectionSetup(
  ports: Pick<QualityPorts, 'standards' | 'defectCatalogue'>,
): InspectionSetup {
  const { standards, defectCatalogue } = ports;
  if (!standards) {
    throw new Error(
      'Reading the inspection setup needs the standards port, and the host did not wire it.',
    );
  }
  const catalogue = defectCatalogue?.() ?? { severityClasses: [], zones: [], defects: [] };
  return inspectionSetupSchema.parse({
    standards: standards().map((entry) => entry.standard),
    ...catalogue,
  });
}
