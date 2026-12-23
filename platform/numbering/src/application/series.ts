import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  bumpCounter,
  findSeriesOfType,
  raiseCounterTo,
  upsertSeries,
} from '../../infra/repository';
import { numberSeries } from '../../infra/schema';
import { canPrintSameNumber, type SeriesTemplate } from '../domain/clash';
import { NumberingError } from '../domain/errors';
import { parseTemplate, renderTemplate } from '../domain/template';

/** Which counter. `branchId` null is a company-wide series; `fiscalYear` null is a master-code series. */
export interface SeriesKey {
  readonly companyId: string;
  readonly branchId?: string | null;
  readonly documentType: string;
  readonly fiscalYear?: { readonly label: string; readonly endYear: number } | null;
}

/** Codes the template may print. Pass what the template uses. */
export interface RenderCodes {
  readonly branchCode?: string | null;
  readonly companyCode?: string | null;
}

export interface AllocatedNumber {
  readonly sequence: number;
  readonly number: string;
}

export interface SaveSeriesInput extends SeriesKey {
  readonly tenantId: string;
  readonly actorId: string;
  readonly template: string;
  readonly prefix?: string;
  /** Longest rendered number allowed. Some countries cap an invoice number at 16. */
  readonly maxLength?: number | null;
  /** First sequence of a new series. Ignored when the series exists. Default 1. */
  readonly startAt?: number;
}

function keyFilter(key: SeriesKey): SQL | undefined {
  return and(
    eq(numberSeries.companyId, key.companyId),
    key.branchId ? eq(numberSeries.branchId, key.branchId) : isNull(numberSeries.branchId),
    eq(numberSeries.documentType, key.documentType),
    key.fiscalYear
      ? eq(numberSeries.fiscalYearLabel, key.fiscalYear.label)
      : isNull(numberSeries.fiscalYearLabel),
  );
}

function isSameSeries(one: SeriesTemplate, other: SeriesTemplate): boolean {
  return (
    one.companyId === other.companyId &&
    one.branchId === other.branchId &&
    one.fiscalYearLabel === other.fiscalYearLabel
  );
}

/** Document numbers are unique per tenant, so no two series of one type may print the same one. */
async function refuseClash(
  tx: AppDatabase,
  documentType: string,
  saved: SeriesTemplate,
): Promise<void> {
  const stored = await findSeriesOfType(tx, documentType);
  const clashing = stored.find(
    (series) => !isSameSeries(series, saved) && canPrintSameNumber(series, saved),
  );
  if (clashing) {
    throw new NumberingError(
      'template_clash',
      `The ${documentType} template "${saved.template}" with prefix "${saved.prefix}" can print the same numbers as the series of company ${clashing.companyId} with template "${clashing.template}" and prefix "${clashing.prefix}". Change the prefix or the fixed text of this template.`,
    );
  }
}

/**
 * Creates a series, or replaces the template, prefix and maximum length of an
 * existing one without moving its counter. The template is validated here:
 * unknown tokens, a missing `{seq}`, `{fy:...}` on a series with no fiscal
 * year or a series with a fiscal year and no `{fy}`, and a template whose fixed
 * text cannot fit `maxLength` are refused. So is one that can print the numbers
 * of another series of the same document type that the caller may see.
 */
export async function saveSeries(tx: AppDatabase, input: SaveSeriesInput): Promise<void> {
  const parsed = parseTemplate(input.template);
  const startAt = input.startAt ?? 1;
  if (parsed.usesFiscalYear && !input.fiscalYear) {
    throw new NumberingError('invalid_template', 'A series without a fiscal year cannot use {fy}.');
  }
  if (input.fiscalYear && !parsed.usesFiscalYear) {
    throw new NumberingError(
      'invalid_template',
      `The ${input.documentType} series restarts each fiscal year, so its template "${input.template}" needs {fy:yy} or {fy:yyyy}.`,
    );
  }
  if (!Number.isSafeInteger(startAt) || startAt < 1) {
    throw new NumberingError('invalid_input', 'startAt must be a positive integer.');
  }
  const maxLength = input.maxLength ?? null;
  if (maxLength !== null && (!Number.isInteger(maxLength) || maxLength < 1)) {
    throw new NumberingError('invalid_input', 'maxLength must be a positive integer.');
  }
  const prefix = input.prefix ?? '';
  if (maxLength !== null) {
    // Branch and company codes are unknown here, so one character stands in; every allocation checks again.
    const sample = renderTemplate(parsed, {
      prefix,
      sequence: startAt,
      fiscalYearEndYear: input.fiscalYear?.endYear ?? null,
      branchCode: 'B',
      companyCode: 'C',
    });
    if (sample.length > maxLength) {
      throw new NumberingError(
        'number_too_long',
        `The template renders ${sample.length} characters, above the limit of ${maxLength}.`,
      );
    }
  }
  const seriesScope = {
    companyId: input.companyId,
    branchId: input.branchId ?? null,
    fiscalYearLabel: input.fiscalYear?.label ?? null,
  };
  await refuseClash(tx, input.documentType, { ...seriesScope, prefix, template: input.template });
  await upsertSeries(
    tx,
    {
      tenantId: input.tenantId,
      ...seriesScope,
      documentType: input.documentType,
      nextValue: startAt,
      createdBy: input.actorId,
    },
    {
      prefix,
      template: input.template,
      maxLength,
      updatedBy: input.actorId,
      updatedAt: new Date(),
    },
  );
}

/**
 * Takes `count` consecutive sequence values and renders them. The counter is
 * moved with one `UPDATE ... RETURNING` in the caller's transaction, so
 * concurrent callers queue on the row and a rollback leaves no gap. The work
 * runs in a savepoint: a template that cannot render (too long, missing
 * branch code) releases the numbers even if the caller catches the error.
 * Keep the transaction short: the row stays locked until it ends.
 */
export async function allocateBlock(
  tx: AppDatabase,
  key: SeriesKey,
  codes: RenderCodes,
  count: number,
): Promise<AllocatedNumber[]> {
  if (!Number.isInteger(count) || count < 1) {
    throw new NumberingError('invalid_input', 'count must be a positive integer.');
  }
  return tx.transaction(async (inner) => {
    const row = await bumpCounter(inner, keyFilter(key), count);
    if (!row) {
      throw new NumberingError('series_not_found', 'No number series exists for that key.');
    }
    const parsed = parseTemplate(row.template);
    const first = row.next - count;
    const numbers: AllocatedNumber[] = [];
    for (let sequence = first; sequence < row.next; sequence += 1) {
      const number = renderTemplate(parsed, {
        prefix: row.prefix,
        sequence,
        fiscalYearEndYear: key.fiscalYear?.endYear ?? null,
        branchCode: codes.branchCode ?? null,
        companyCode: codes.companyCode ?? null,
      });
      if (row.maxLength !== null && number.length > row.maxLength) {
        throw new NumberingError(
          'number_too_long',
          `Number ${number} is longer than the limit of ${row.maxLength}.`,
        );
      }
      numbers.push({ sequence, number });
    }
    return numbers;
  });
}

export async function allocate(
  tx: AppDatabase,
  key: SeriesKey,
  codes: RenderCodes = {},
): Promise<AllocatedNumber> {
  const [first] = await allocateBlock(tx, key, codes, 1);
  if (!first) {
    throw new Error('allocateBlock returned no number.');
  }
  return first;
}

/**
 * For imported codes: the counter moves to one past `maxExisting`, the highest
 * sequence already used. It never moves backwards. Returns the next sequence.
 */
export async function seedFromImported(
  tx: AppDatabase,
  key: SeriesKey,
  maxExisting: number,
): Promise<number> {
  if (!Number.isSafeInteger(maxExisting) || maxExisting < 0) {
    throw new NumberingError('invalid_input', 'maxExisting must be a non-negative integer.');
  }
  const next = await raiseCounterTo(tx, keyFilter(key), maxExisting + 1);
  if (next === undefined) {
    throw new NumberingError('series_not_found', 'No number series exists for that key.');
  }
  return next;
}
