import type { HeadlineMeasure } from '@loomtiq/contracts';
import type { QualityPorts } from './ports';

/**
 * The one measure that suppliers are compared by: the headline of the default standard. Null when it
 * names none. A lot judged by a standard with another headline is left out of every average.
 */
export function headlineMeasureOf({
  standards,
}: Pick<QualityPorts, 'standards'>): HeadlineMeasure | null {
  const found = standards?.().find(({ standard }) => standard.isDefault)?.standard;
  const measure = found?.measures.find(({ code }) => code === found.headlineMeasureCode);
  return measure ? { code: measure.code, label: measure.label, decimals: measure.decimals } : null;
}
