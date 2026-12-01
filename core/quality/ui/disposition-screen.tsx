import { useCallback } from 'react';
import { EmptyState, ErrorState, LoadingState, useLoaded } from '@loomtiq/ui/form';
import { DecisionForm } from './decision-form';
import type { QualityDecisionApi } from './quality-read-api';
import { RequestSummary } from './request-summary';

export interface DispositionScreenProps {
  api: QualityDecisionApi;
  requestId: string;
  /** The user's `quality.disposition.save` right. */
  canDecide: boolean;
  onDecided: (result: DispositionResult) => void;
}

const DECIDABLE_STATES = ['ready', 'awaiting_decision'];

/** One inspection request and the decision on it: release the lot, or reject it with a reason. */
export function DispositionScreen({
  api,
  requestId,
  canDecide,
  onDecided,
}: DispositionScreenProps) {
  const load = useCallback(() => api.request(requestId), [api, requestId]);
  const loaded = useLoaded(load);
  if (loaded.kind === 'loading') {
  }
  if (loaded.kind === 'failed') {
  }
  const row = loaded.value;
  if (row === null) {
  }
  return (
  );
}
