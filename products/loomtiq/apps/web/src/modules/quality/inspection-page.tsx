import { Suspense, useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { EmptyState, ErrorState, InlineAlert, LoadingState } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages } from '@loomtiq/ui/shell';
import { httpInspectionApi, type QualityInspectionApi } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { captureScreenOf, defaultScoringMethod, type CaptureScreenProps } from './capture-screens';

type MethodState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'none' } | { kind: 'ready'; key: string };

/** The scoring method of the request's inspection, which decides the screen that captures it. */
function useScoringMethod(api: QualityInspectionApi, requestId: string) {
  const [state, setState] = useState<MethodState>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const run = await api.run(requestId);
      setState(
        run === null
          ? { kind: 'none' }
          : { kind: 'ready', key: run.standard.scoringMethodKey ?? defaultScoringMethod },
      );
    } catch {
      setState({ kind: 'failed' });
    }
  }, [api, requestId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, retry: () => void load() };
}

/** The capture screen of the inspection's scoring method, or why there is none to show. */
function CaptureByMethod(props: CaptureScreenProps) {
  const t = useMessages();
  const { state, retry } = useScoringMethod(props.api, props.requestId);
  const CaptureScreen = state.kind === 'ready' ? captureScreenOf(state.key) : undefined;
  if (CaptureScreen !== undefined) {
    return (
      <Suspense fallback={<LoadingState />}>
        <CaptureScreen {...props} />
      </Suspense>
    );
  }
  return (
    <PageFrame
      crumbs={[{ labelKey: 'nav.quality' }, { labelKey: 'nav.quality.inspections' }]}
      titleKey="nav.quality.capture"
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="inspection.capture.error.load" onRetry={retry} />
      ) : null}
      {state.kind === 'none' ? (
        <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />
      ) : null}
      {state.kind === 'ready' ? (
        <InlineAlert
          tone="error"
          title={t('inspection.capture.error.noScreen', { method: state.key })}
        />
      ) : null}
    </PageFrame>
  );
}

/** Route chunk. The capture screen of the inspection's scoring method loads after this page. */
export default function InspectionPage() {
  const session = useSession();
  const params = useParams();
  const navigate = useNavigate();
  const [api] = useState(() => httpInspectionApi());
  const menu = session.menu;
  const requestId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'quality.inspection.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!requestId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <CaptureByMethod
      api={api}
      requestId={requestId}
      canCapture={allows(menu, 'quality.inspection.save')}
      onFinished={() => {
        void navigate('/quality/worklist');
      }}
    />
  );
}
