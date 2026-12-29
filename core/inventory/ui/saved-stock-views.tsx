import { useState } from 'react';
import { stockStatuses } from '@loomtiq/contracts';
import { Button, DisabledReason, FormDialog, Select, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StockFilterValues, StockGrouping } from './stock-filters';

/** Longest name the saved-view contract accepts. */
const savedViewNameMax = 60;

/**
 * A named set of stock filters and a grouping. The fields match the saved-view contract.
 * Inventory keeps its own copy of the shape so this screen does not wait on that contract.
 */
export interface SavedStockView {
  name: string;
  filters: {
    search?: string;
    itemId?: string;
    variantId?: string;
    locationId?: string;
    locationType?: string;
    status?: string;
    stateKey?: string;
    lotId?: string;
  };
  grouping: 'item_lot' | 'place';
}

/** The host's saved views, and the write that stores one more. Without this the menu is not drawn. */
export interface SavedStockViewsSetup {
  views: readonly SavedStockView[];
  save: (view: SavedStockView) => Promise<void>;
}

function isSavedGrouping(groupBy: StockGrouping): groupBy is SavedStockView['grouping'] {
  return groupBy === 'item_lot' || groupBy === 'place';
}

function statusOf(value: string | undefined): StockFilterValues['status'] {
  if (value === undefined) {
    return '';
  }
  return stockStatuses.find((status) => status === value) ?? '';
}

/** The view to store for the filters on screen. Null when no grouping is chosen: a view always has one. */
export function viewFromFilters(name: string, filters: StockFilterValues): SavedStockView | null {
  if (!isSavedGrouping(filters.groupBy)) {
    return null;
  }
  const search = filters.search.trim();
  return {
    name: name.trim(),
    grouping: filters.groupBy,
    filters: {
      ...(search === '' ? {} : { search }),
      ...(filters.locationId === '' ? {} : { locationId: filters.locationId }),
      ...(filters.status === '' ? {} : { status: filters.status }),
      ...(filters.stateKey === '' ? {} : { stateKey: filters.stateKey }),
    },
  };
}

/** The filters a saved view puts back on the page. */
export function filtersFromView(view: SavedStockView): StockFilterValues {
  return {
    search: view.filters.search ?? '',
    locationId: view.filters.locationId ?? '',
    status: statusOf(view.filters.status),
    stateKey: view.filters.stateKey ?? '',
    groupBy: view.grouping,
  };
}

function SavedViewsMenu({
  views,
  onChoose,
}: {
  views: readonly SavedStockView[];
  onChoose: (view: SavedStockView) => void;
}) {
  const t = useMessages();
  return (
    <Select
      aria-label={t('inventory.stock.view.menu')}
      placeholder={t('inventory.stock.view.menu')}
      width="compact"
      options={views.map((view) => ({ value: view.name, label: view.name }))}
      onChange={(name) => {
        const chosen = views.find((view) => view.name === name);
        if (chosen !== undefined) {
          onChoose(chosen);
        }
      }}
    />
  );
}

function SaveViewDialog({
  filters,
  save,
  onClose,
  onFailed,
}: {
  filters: StockFilterValues;
  save: (view: SavedStockView) => Promise<void>;
  onClose: () => void;
  onFailed: () => void;
}) {
  const t = useMessages();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();

  const confirm = async () => {
    const view = viewFromFilters(trimmed, filters);
    if (view === null) {
      return;
    }
    setBusy(true);
    try {
      await save(view);
      onClose();
    } catch {
      onFailed();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialog
      open
      title={t('inventory.stock.saveView')}
      confirmLabel={t('inventory.stock.saveView')}
      confirmDisabled={trimmed === '' || trimmed.length > savedViewNameMax}
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      <TextField
        labelKey="inventory.stock.view.name"
        name="savedViewName"
        value={name}
        onChange={setName}
      />
    </FormDialog>
  );
}

/** The views menu and Save view. Drawn only when the host gives views. */
export function SavedStockViews({
  savedViews,
  filters,
  onApply,
}: {
  savedViews: SavedStockViewsSetup;
  filters: StockFilterValues;
  onApply: (filters: StockFilterValues) => void;
}) {
  const t = useMessages();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const canSave = isSavedGrouping(filters.groupBy);

  return (
    <>
      <SavedViewsMenu
        views={savedViews.views}
        onChoose={(view) => {
          setFailed(false);
          onApply(filtersFromView(view));
        }}
      />
      {canSave ? (
        <Button
          onClick={() => {
            setFailed(false);
            setDialogOpen(true);
          }}
        >
          {t('inventory.stock.saveView')}
        </Button>
      ) : (
        <DisabledReason reason={t('inventory.stock.view.needsGrouping')}>
          {t('inventory.stock.saveView')}
        </DisabledReason>
      )}
      {dialogOpen ? (
        <SaveViewDialog
          filters={filters}
          save={savedViews.save}
          onClose={() => setDialogOpen(false)}
          onFailed={() => setFailed(true)}
        />
      ) : null}
      {failed ? <p className="lq-section-note">{t('inventory.stock.view.failed')}</p> : null}
    </>
  );
}
