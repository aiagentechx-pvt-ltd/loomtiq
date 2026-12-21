import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { unitLookupSchema, waitingLimits } from '@loomtiq/contracts';
import { BASE_UNITS } from '@loomtiq/quantity';
import { LoadingState, type LookupOption } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { GateScreen, httpGateApi, type ExpectedReceiptChoice } from '@loomtiq/gate/ui';
import { httpPurchasingApi } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const EXPECTED_PAGE_SIZE = 50;
const UNIT_LOOKUP_PATH = '/master-data/reference/lookups/units';
const UNIT_LOOKUP_PAGE_SIZE = 100;
const WEIGHT_DIMENSION = 'mass';

const unitLookupEnvelope = z.object({ ['data']: unitLookupSchema });

/** The mass base unit leads, because the weight fields default to the first unit; the rest keep the catalogue's order. */
function baseUnitFirst<Unit extends { standardCode: string }>(units: readonly Unit[]): Unit[] {
  const baseUnit = BASE_UNITS.mass;
  return [
    ...units.filter((unit) => unit.standardCode === baseUnit),
    ...units.filter((unit) => unit.standardCode !== baseUnit),
  ];
}

type WeightUnitsLoad =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; units: readonly LookupOption[] };

/**
 * The mass units of the unit catalogue. A failed read keeps the weight fields off and says so,
 * and `retry` reads again without hiding the form, so what the guard typed stays.
 */
function useWeightUnits(): { load: WeightUnitsLoad; retry: () => void } {
  const [load, setLoad] = useState<WeightUnitsLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const query = new URLSearchParams({
      dimension: WEIGHT_DIMENSION,
      pageSize: String(UNIT_LOOKUP_PAGE_SIZE),
    });
    void fetch(`${UNIT_LOOKUP_PATH}?${query.toString()}`, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`GET ${UNIT_LOOKUP_PATH} answered ${String(response.status)}`);
        }
        return response.json();
      })
      .then((body) => {
        if (cancelled) return;
        const lookup = unitLookupEnvelope.parse(body);
        setLoad({
          kind: 'ready',
          units: baseUnitFirst(
            lookup['data'].rows.filter((unit) => unit.dimension === WEIGHT_DIMENSION),
          ).map((unit) => ({ value: unit.code, label: unit.name })),
        });
      })
      // A guard can still gate a vehicle in without weights, so a failed read leaves the fields off.
      .catch(() => {
        if (!cancelled) setLoad({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { load, retry };
}

function useExpectedReceiptChoices() {
  const [choices, setChoices] = useState<readonly ExpectedReceiptChoice[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const api = httpPurchasingApi();
    void api
      .inboundBoard({ pageSize: EXPECTED_PAGE_SIZE, stage: 'expected' })
      .then((page) => {
        if (cancelled) return;
        setChoices(
          page.rows
            .filter(
              (
                row,
              ): row is typeof row & { expectedReceiptId: string; expectedReceiptNumber: string } =>
                row.expectedReceiptId !== null &&
                row.expectedReceiptNumber !== null &&
                row.expectedReceiptNumber !== '',
            )
            .map((row) => ({
              expectedReceiptId: row.expectedReceiptId,
              expectedReceiptNumber: row.expectedReceiptNumber,
              supplier: { code: row.supplier.code, name: row.supplier.name },
            })),
        );
      })
      .catch(() => {
        if (!cancelled) setChoices([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return choices;
}

/** Route chunk. Gate loads with this page, not with the shell entry. */
export default function GatePage() {
  const session = useSession();
  const [api] = useState(() => httpGateApi());
  const [purchasing] = useState(() => httpPurchasingApi());
  const choices = useExpectedReceiptChoices();
  const { load: weightUnitsLoad, retry: retryWeightUnits } = useWeightUnits();
  const menu = session.menu;

  const loadWaiting = useCallback(
    async (expectedReceiptIds: readonly string[]) => {
      if (expectedReceiptIds.length === 0) {
        return [];
      }
      const groups = Array.from(
        { length: Math.ceil(expectedReceiptIds.length / waitingLimits.expectedReceiptsPerReadMax) },
        (_, index) =>
          expectedReceiptIds.slice(
            index * waitingLimits.expectedReceiptsPerReadMax,
            (index + 1) * waitingLimits.expectedReceiptsPerReadMax,
          ),
      );
      const pages = await Promise.all(groups.map((ids) => purchasing.waitingStatus(ids)));
      return pages.flatMap((page) => page.rows);
    },
    [purchasing],
  );

  if (!menu || !allowsScreen(menu, 'gate.visit.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (choices === null || weightUnitsLoad.kind === 'loading') {
    return <LoadingState />;
  }

  return (
    <GateScreen
      api={api}
      expectedReceiptChoices={choices}
      loadWaiting={loadWaiting}
      uploadPhoto={(file) => purchasing.uploadPhoto(file)}
      weightUnits={weightUnitsLoad.kind === 'ready' ? weightUnitsLoad.units : undefined}
      weightUnitsFailed={
        weightUnitsLoad.kind === 'failed' ? { onRetry: retryWeightUnits } : undefined
      }
      findGatePass={(code) => purchasing.gatePassByCode(code)}
      canRecordGateIn={allows(menu, 'gate.visit.save')}
      canRecordGateOut={allows(menu, 'gate.visit.edit')}
    />
  );
}
