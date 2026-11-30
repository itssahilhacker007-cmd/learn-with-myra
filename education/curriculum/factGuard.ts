import type { KnowledgeRecord } from './types';

export type FactVerdict = { status: 'supported' | 'contradicted' | 'unknown'; relation?: 'unit_fraction' };

/** Only the explicitly encoded English unit-quarter relation is supported. */
export function assessKnownFacts(wording: string, facts: KnowledgeRecord[]): FactVerdict {
  const quarter = facts.some((record) => record.kind === 'fact' && record.factRule?.type === 'unit_fraction'
    && record.factRule.denominator === 4 && record.factRule.unitName === 'quarter');
  if (!quarter) return { status: 'unknown' };
  const text = wording.normalize('NFKC').toLowerCase();
  if (/(?:four|4)\s+(?:equal\s+)?parts?\s+(?:are|is)\s+(?:contained\s+)?in\s+(?:one|a)\s+quarter\b/.test(text)
    || /(?:one|a)\s+quarter\s+contains?\s+(?:four|4)\s+parts?\b/.test(text)) {
    return { status: 'contradicted', relation: 'unit_fraction' };
  }
  if (/(?:one|a)\s+quarter\s+is\s+one\s+of\s+(?:four|4)\s+equal\s+parts?\b/.test(text)) {
    // This verdict is about the encoded relation, never the whole explanation.
    return { status: 'supported', relation: 'unit_fraction' };
  }
  return { status: 'unknown', relation: 'unit_fraction' };
}
