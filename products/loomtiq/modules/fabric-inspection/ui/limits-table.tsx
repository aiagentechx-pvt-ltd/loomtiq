import type { StandardLimits, TenantLimits } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { limitLabels, limitCodes } from './limits-draft';
import { limitText } from './score-measures';

/** The limit that applies: the tenant's own, marked in words, or the default. */
function AppliedLimit({
  ownLimit,
  packLimit,
}: {
  ownLimit: string | undefined;
  packLimit: string;
}) {
  const t = useMessages();
  if (ownLimit === undefined) {
    return <>{limitText(packLimit)}</>;
  }
  return (
    <>
      <StatusChip tone="info">{t('inspection.limits.own')}</StatusChip> {limitText(ownLimit)}
    </>
  );
}

/** Each limit with its default, the one in use now and, when a change is planned, the next one. */
export function LimitsTable({ limits }: { limits: StandardLimits }) {
  const t = useMessages();
  const { packLimits, current, planned, label } = limits;
  const periods: { key: string; title: string; own: TenantLimits | null }[] = [
    { key: 'current', title: t('inspection.limits.column.current'), own: current },
  ];
  if (planned !== null) {
    const date = formatPlainDate(planned.validFrom);
    const title = t('inspection.limits.column.planned', { date });
    periods.push({ key: 'planned', title, own: planned });
  }
  const rows = limitCodes.flatMap((limitCode) => {
    const packLimit = packLimits[limitCode];
    return packLimit === undefined ? [] : [{ limitCode, packLimit }];
  });
  return (
    <div className="lq-plan-table-scroll">
      <table className="lq-plan-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">{t('inspection.limits.column.limit')}</th>
            <th scope="col" className="lq-qty">
              {t('inspection.limits.column.default')}
            </th>
            {periods.map(({ key, title }) => (
              <th key={key} scope="col" className="lq-qty">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ limitCode, packLimit }) => (
            <tr key={limitCode}>
              <td>{t(limitLabels[limitCode])}</td>
              <td className="lq-qty">{limitText(packLimit)}</td>
              {periods.map(({ key, own }) => (
                <td key={key} className="lq-qty">
                  <AppliedLimit ownLimit={own?.limits[limitCode]} packLimit={packLimit} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
