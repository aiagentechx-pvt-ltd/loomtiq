import type { TargetField } from './types';

export interface SuggestRequest {
  sourceHeaders: string[];
  /** A few sample values per header, to help a model-based suggester. */
  sampleValues: Record<string, string[]>;
  targetFields: TargetField[];
}

export interface SuggestedColumn {
  source: string;
  target: string;
  /** 0 to 1. */
  confidence: number;
  translations?: Record<string, string>;
}

export interface SuggestedMapping {
  columns: SuggestedColumn[];
  unmappedSources: string[];
  unmappedTargets: string[];
}

/** Port: proposes a mapping for a person to confirm (technical plan D33). A model-backed adapter can implement it. */
export interface MappingSuggester {
  suggest(request: SuggestRequest): Promise<SuggestedMapping>;
}

/** "Item Code", "item_code" and "itemCode" all become "itemcode". */
const normalise = (s: string): string =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

function bigrams(s: string): string[] {
  if (s.length < 2) return [s];
  return Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
}

/** Sorensen-Dice similarity of two normalised names, 1 for equal names. */
export function nameSimilarity(a: string, b: string): number {
  const x = normalise(a);
  const y = normalise(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const pool = bigrams(y);
  let hits = 0;
  for (const g of bigrams(x)) {
    const at = pool.indexOf(g);
    if (at >= 0) {
      hits += 1;
      pool.splice(at, 1);
    }
  }
  return (2 * hits) / (bigrams(x).length + bigrams(y).length);
}

/**
 * Deterministic suggester: pairs headers with target field names (and labels) by name
 * similarity, best pair first, one header per field. No model is called.
 */
export function createNameSimilaritySuggester(minimumConfidence = 0.5): MappingSuggester {
  return {
    async suggest({ sourceHeaders, targetFields }) {
      const pairs = sourceHeaders.flatMap((source) =>
        targetFields.map((f) => ({
          source,
          target: f.name,
          confidence: Math.max(nameSimilarity(source, f.name), f.label ? nameSimilarity(source, f.label) : 0),
        })),
      );
      pairs.sort((p, q) => q.confidence - p.confidence);
      const usedSources = new Set<string>();
      const usedTargets = new Set<string>();
      const columns: SuggestedColumn[] = [];
      for (const p of pairs) {
        if (p.confidence < minimumConfidence || usedSources.has(p.source) || usedTargets.has(p.target)) continue;
        usedSources.add(p.source);
        usedTargets.add(p.target);
        columns.push({ ...p, confidence: Math.round(p.confidence * 100) / 100 });
      }
      return {
        columns,
        unmappedSources: sourceHeaders.filter((h) => !usedSources.has(h)),
        unmappedTargets: targetFields.map((f) => f.name).filter((n) => !usedTargets.has(n)),
      };
    },
  };
}
