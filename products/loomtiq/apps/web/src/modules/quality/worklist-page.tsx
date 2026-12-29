import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { inventoryReadLimits } from '@loomtiq/contracts';
import type { SelectOption } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import { listLocations } from '@loomtiq/inventory/ui';
import { httpInspectionApi, httpQualityApi, InspectorWorklist } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { requestPath } from './request-path';

/** Quality places for the move dialog. Nothing is loaded for a user who cannot move material. */
function useInspectionPlaces(canMove: boolean): readonly SelectOption<string>[] {
  const [places, setPlaces] = useState<readonly SelectOption<string>[]>([]);

  useEffect(() => {
    if (!canMove) {
      return;
    }
    let cancelled = false;
    listLocations(fetch, { type: 'quality', pageSize: inventoryReadLimits.pageSizeMax }).then(
      (list) => {
        if (!cancelled) {
          setPlaces(list.rows.map((row) => ({ value: row.id, label: `${row.code} ${row.name}` })));
        }
      },
      () => {
        // The worklist stays usable; the move dialog then offers no place to choose.
        if (!cancelled) {
          setPlaces([]);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [canMove]);

  return places;
}

/** Route chunk. The inspector worklist loads with this page, not with the shell entry. */
export default function WorklistPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpQualityApi());
  const [inspectionApi] = useState(() => httpInspectionApi());
  const menu = session.menu;
  const canMove = allows(menu, 'quality.inspection-move.save');
  const canDecide = allows(menu, 'quality.disposition.save');
  const canInspect = allows(menu, 'quality.inspection.save');
  const canAssign = allows(menu, 'quality.request.edit');
  const canReadInspectionSetup = allows(menu, 'quality.inspection.view');
  const inspectionPlaces = useInspectionPlaces(canMove);
  if (!menu || !allowsScreen(menu, 'quality.request.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <InspectorWorklist
      api={api}
      canMove={canMove}
      canDecide={canDecide}
      canInspect={canInspect}
      canAssign={canAssign}
      inspectionApi={canReadInspectionSetup ? inspectionApi : undefined}
      inspectionPlaces={inspectionPlaces}
      onOpenRequest={(row) => {
        void navigate(requestPath(row.requestId));
      }}
      onOpenInspection={(row) => {
        void navigate(`/quality/inspections/${encodeURIComponent(row.requestId)}`);
      }}
    />
  );
}
