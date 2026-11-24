import { useEffect, useState, type FormEvent } from 'react';
import {
  unitLevels,
  type CostCentreData,
  type CostCentreMappingData,
  type UnitLevel,
  type UnitNode,
} from '@loomtiq/contracts';
import {
  Button,
  Checkbox,
  DateField,
  EmptyState,
  EntityDrawer,
  ErrorState,
  LoadingState,
  LookupSelect,
  StatusChip,
  TextField,
} from '@loomtiq/ui/form';
import { translate, useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { CostCentreApi } from './cost-centre-api';
import { formatPlainDate, instantToPlainDate, plainDateToInstant } from './plain-date';

export interface CostCentreScreenProps {
  api: CostCentreApi;
  canSave: boolean;
  canEdit: boolean;
  /** Today at the branch, YYYY-MM-DD. Mappings are read as of this date. */
  today: string;
}

type StatusFilter = 'all' | 'active' | 'inactive';

function levelLabel(level: UnitLevel): string {
  return translate(`org.level.${level}`);
}

function fieldErrors(failure: WriteFailureBody | null): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of failure?.fields ?? []) {
    map[item.field] ??= item.message;
  }
  return map;
}

export function CostCentreScreen({ api, canSave, canEdit, today }: CostCentreScreenProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [rows, setRows] = useState<readonly CostCentreData[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [mapped, setMapped] = useState<'any' | UnitLevel>('any');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [reload, setReload] = useState(0);
  const [drawer, setDrawer] = useState<{ id: string | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .list({
        asOf: today,
        search,
        status,
        ...(mapped === 'any' ? {} : { mappedLevel: mapped }),
      })
      .then((data) => {
        if (!cancelled) {
          setRows(data.rows);
          setFailed(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, today, search, mapped, status, reload]);

  return (
    <section aria-label={t('costCentre.title')} className="lq-org-screen">
      {canSave ? (
        <div className="lq-heading-row">
          <span className="lq-grow" />
          <Button
            primary
            onClick={() => {
              setDrawer({ id: null });
            }}
          >
            {t('costCentre.new')}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className="lq-section-note">
          {notice}
        </p>
      ) : null}
      <div className="lq-table-card">
        <div className="lq-filter-row">
          <TextField
            id="cost-centre-search"
            labelKey="costCentre.search"
            name="search"
            filter
            value={search}
            onChange={setSearch}
          />
          <LookupSelect
            id="cc-mapped"
            name="mapped"
            labelKey="costCentre.filter.mapped"
            value={mapped}
            options={[
              { value: 'any', label: t('costCentre.filter.anyLevel') },
              ...unitLevels.map((level) => ({ value: level, label: levelLabel(level) })),
            ]}
            onChange={(value) => {
              setMapped(unitLevels.find((level) => level === value) ?? 'any');
            }}
          />
          <LookupSelect
            id="cc-status"
            name="status"
            labelKey="costCentre.filter.status"
            value={status}
            options={[
              { value: 'all', label: t('costCentre.filter.statusAll') },
              { value: 'active', label: t('status.active') },
              { value: 'inactive', label: t('status.inactive') },
            ]}
            onChange={(value) => {
              setStatus(value === 'active' || value === 'inactive' ? value : 'all');
            }}
          />
        </div>
        {failed ? (
          <ErrorState
            titleKey="costCentre.error.load"
            onRetry={() => {
              setReload((value) => value + 1);
            }}
          />
        ) : rows === null ? (
          <LoadingState />
        ) : rows.length === 0 ? (
          <EmptyState kind="nothing-yet" titleKey="costCentre.empty" />
        ) : (
          <table className="lq-plan-table">
            <thead>
              <tr>
                <th scope="col">{t('costCentre.column.code')}</th>
                <th scope="col">{t('costCentre.column.name')}</th>
                <th scope="col">{t('costCentre.column.mappedTo')}</th>
                <th scope="col">{t('costCentre.column.mustBeChosenOn')}</th>
                <th scope="col">{t('costCentre.column.status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {canEdit ? (
                      <button
                        type="button"
                        className="lq-code-link"
                        onClick={() => {
                          setDrawer({ id: row.id });
                        }}
                      >
                        {row.code}
                      </button>
                    ) : (
                      row.code
                    )}
                  </td>
                  <td>{row.description}</td>
                  <td>
                    {row.mappings.length === 0 ? (
                      <span className="lq-section-note">{t('costCentre.none')}</span>
                    ) : (
                      row.mappings.map((item) => (
                        <div key={item.id}>
                          <span>{levelLabel(item.level)}</span> <span>{item.unitCode}</span>{' '}
                          <span>{item.unitName}</span>
                        </div>
                      ))
                    )}
                  </td>
                  <td>
                    {row.mustBeChosenOn.length === 0 ? (
                      <span className="lq-section-note">{t('costCentre.none')}</span>
                    ) : (
                      row.mustBeChosenOn.join(', ')
                    )}
                  </td>
                  <td>
                    <StatusChip tone={row.active ? 'success' : 'neutral'}>
                      {row.active ? t('status.active') : t('status.inactive')}
                    </StatusChip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {drawer ? (
        <CostCentreDrawer
          api={api}
          id={drawer.id}
          today={today}
          timeZone={timeZone}
          onClose={() => {
            setDrawer(null);
          }}
          onSaved={(saved) => {
            setDrawer(null);
            setNotice(translate('costCentre.saved', { code: saved.code }));
            setReload((value) => value + 1);
          }}
        />
      ) : null}
    </section>
  );
}

interface PendingMapping {
  unitId: string;
  validFrom: string;
}

function CostCentreDrawer({
  api,
  id,
  today,
  timeZone,
  onClose,
  onSaved,
}: {
  api: CostCentreApi;
  id: string | null;
  today: string;
  timeZone: string;
  onClose: () => void;
  onSaved: (saved: CostCentreData) => void;
}) {
  const t = useMessages();
  const [existing, setExisting] = useState<CostCentreData | null>(null);
  const [units, setUnits] = useState<readonly UnitNode[]>([]);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [types, setTypes] = useState('');
  const [active, setActive] = useState(true);
  const [pending, setPending] = useState<PendingMapping[]>([]);
  const [ending, setEnding] = useState<string[]>([]);
  const [unitId, setUnitId] = useState('');
  const [from, setFrom] = useState(today);
  const [failure, setFailure] = useState<WriteFailureBody | null>(null);
  const errors = fieldErrors(failure);

  useEffect(() => {
    let cancelled = false;
    void api.units(today).then((rows) => {
      if (!cancelled) {
        setUnits(rows);
      }
    });
    if (id) {
      void api.get(id, today).then((row) => {
        if (!cancelled && row) {
          setExisting(row);
          setDescription(row.description);
          setTypes(row.mustBeChosenOn.join(', '));
          setActive(row.active);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [api, id, today]);

  const unitLabel = (value: string) => {
    const unit = units.find((item) => item.id === value);
    return unit ? `${unit.code} · ${unit.name}` : value;
  };

  function typeList(): string[] {
    return types
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = existing
      ? await api.update(existing.id, {
          description: description.trim(),
          active,
          mustBeChosenOn: typeList(),
          addMappings: pending.map((item) => ({ ...item, validTo: null })),
          endMappings: ending.map((mapping) => ({ id: mapping, validTo: today })),
          version: existing.version,
        })
      : await api.create({
          code: code.trim(),
          description: description.trim(),
          mustBeChosenOn: typeList(),
          mappings: pending.map((item) => ({ ...item, validTo: null })),
        });
    if (result.ok) {
      onSaved(result.data);
      return;
    }
    setFailure(result.failure);
  }

  function mappingLine(item: CostCentreMappingData): string {
    const values = {
      level: levelLabel(item.level),
      unit: `${item.unitCode} ${item.unitName}`.trim(),
      from: formatPlainDate(item.validFrom),
    };
    return item.validTo
      ? t('costCentre.mappings.rowEnds', { ...values, to: formatPlainDate(item.validTo) })
      : t('costCentre.mappings.row', values);
  }

  return (
    <EntityDrawer
      open
      mode={existing || id ? 'edit' : 'create'}
      width={640}
      titleKey={id ? 'costCentre.drawer.edit' : 'costCentre.drawer.create'}
      primaryKey={id ? 'costCentre.drawer.save' : 'costCentre.drawer.createAction'}
      formId="cost-centre-form"
      onClose={onClose}
    >
      <form id="cost-centre-form" noValidate onSubmit={(event) => void submit(event)}>
        <TextField
          id="cc-code"
          name="code"
          labelKey="costCentre.field.code"
          required
          readOnly={Boolean(id)}
          value={id ? (existing?.code ?? '') : code}
          error={errors.code}
          onChange={setCode}
        />
        <TextField
          id="cc-description"
          name="description"
          labelKey="costCentre.field.description"
          required
          value={description}
          error={errors.description}
          onChange={setDescription}
        />
        <TextField
          id="cc-types"
          name="mustBeChosenOn"
          labelKey="costCentre.field.mustBeChosenOn"
          optional
          hint={t('costCentre.field.mustBeChosenOn.hint')}
          value={types}
          error={errors.mustBeChosenOn}
          onChange={setTypes}
        />
        {id ? (
          <Checkbox checked={active} onChange={setActive}>
            {t('costCentre.field.active')}
          </Checkbox>
        ) : null}
        <fieldset>
          <legend>{t('costCentre.mappings')}</legend>
          {(existing?.allMappings ?? []).length === 0 && pending.length === 0 ? (
            <p>{t('costCentre.mappings.none')}</p>
          ) : null}
          <ul>
            {(existing?.allMappings ?? []).map((item) => (
              <li key={item.id}>
                {mappingLine(item)}
                {(item.validTo === null || item.validTo > today) && !ending.includes(item.id) ? (
                  <Button
                    onClick={() => {
                      setEnding([...ending, item.id]);
                    }}
                  >
                    {t('costCentre.mappings.end')}
                  </Button>
                ) : null}
              </li>
            ))}
            {pending.map((item) => (
              <li key={`${item.unitId}-${item.validFrom}`}>
                {t('costCentre.mappings.pending', {
                  unit: unitLabel(item.unitId),
                  from: formatPlainDate(item.validFrom),
                })}
              </li>
            ))}
          </ul>
          <LookupSelect
            id="cc-unit"
            name="unit"
            labelKey="costCentre.mappings.unit"
            value={unitId}
            options={units.map((unit) => ({
              value: unit.id,
              label: `${levelLabel(unit.level)} · ${unit.code} · ${unit.name}`,
            }))}
            onChange={setUnitId}
          />
          <DateField
            labelKey="costCentre.mappings.from"
            name="from"
            value={plainDateToInstant(from, timeZone)}
            onChange={(utc) => {
              if (utc) {
                setFrom(instantToPlainDate(utc, timeZone));
              }
            }}
          />
          <Button
            disabled={unitId === ''}
            onClick={() => {
              setPending([...pending, { unitId, validFrom: from }]);
              setUnitId('');
            }}
          >
            {t('costCentre.mappings.add')}
          </Button>
          {errors.addMappings ? <p role="alert">{errors.addMappings}</p> : null}
          {errors.endMappings ? <p role="alert">{errors.endMappings}</p> : null}
        </fieldset>
        {failure && Object.keys(errors).length === 0 ? <p role="alert">{failure.message}</p> : null}
      </form>
    </EntityDrawer>
  );
}
