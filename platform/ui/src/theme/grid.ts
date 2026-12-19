import { themeQuartz } from 'ag-grid-community';
import { loomtiqTheme, fontFamily, type ColorScheme, type Density } from './palette';
import { densityMetrics } from './themes';

/** A screen's own grid geometry. The theme must hear it: it sets the cell line-height from it. */
export interface GridGeometry {
  rowHeight?: number | undefined;
  headerHeight?: number | undefined;
}

/**
 * Master-list grid parameters per colour scheme and density.
 * Community theming API (`themeQuartz.withParams`). Floor recent scans are not this grid.
 */
export function gridParams(scheme: ColorScheme, density: Density, geometry: GridGeometry = {}) {
  const c = loomtiqTheme[scheme];
  const m = densityMetrics[density];
  return {
    fontFamily,
    fontSize: m.dataFontSize,
    headerFontSize: 12,
    headerFontWeight: 600,
    spacing: 8,
    rowHeight: geometry.rowHeight ?? m.gridRowHeight,
    headerHeight: geometry.headerHeight ?? m.gridHeaderHeight,
    // AG Grid keeps an auto-height body at least 150px tall: an empty band under a short page.
    autoHeightMinBodyHeight: geometry.rowHeight ?? m.gridRowHeight,
    backgroundColor: c.surface,
    foregroundColor: c.text,
    headerBackgroundColor: c.tableHeader.fill,
    headerTextColor: c.tableHeader.text,
    headerColumnResizeHandleColor: c.tableHeader.idle,
    borderColor: c.border,
    accentColor: c.primary,
    selectedRowBackgroundColor: c.primarySoft,
    oddRowBackgroundColor: c.surface,
    rowHoverColor: c.hover,
    cellHorizontalPadding: m.gridCellPadding,
    wrapperBorderRadius: 8,
    checkboxUncheckedBorderColor: c.controlBorder,
    browserColorScheme: scheme,
  };
}

export function lqGridTheme(scheme: ColorScheme, density: Density, geometry: GridGeometry = {}) {
  return themeQuartz.withParams(gridParams(scheme, density, geometry));
}

export const gridSelectionWidth = 40;
export const gridPageSizes = [25, 50, 100] as const;
export type GridPageSize = (typeof gridPageSizes)[number];

/**
 * The tallest a grid body grows before its rows scroll inside it, under a sticky header.
 * A capped body ends on a whole row.
 */
export const gridMaxBodyHeight = 432;

export type GridBodyLayout =
  | { domLayout: 'autoHeight' }
  | { domLayout: 'normal'; height: number | '100%' };

/**
 * How tall a grid's body is. A page of rows that fits under the cap is exactly as tall as its
 * rows (AG Grid measures it, scrollbar included), so a short list leaves no empty band and a
 * long one is never cut mid-row. An infinite grid fills its container.
 */
export function gridBodyLayout(input: {
  rowCount: number;
  rowHeight: number;
  headerHeight: number;
  infinite: boolean;
}): GridBodyLayout {
  if (input.infinite) {
    return { domLayout: 'normal', height: '100%' };
  }
  const frame = input.headerHeight + 2;
  if (frame + input.rowCount * input.rowHeight <= gridMaxBodyHeight) {
    return { domLayout: 'autoHeight' };
  }
  const shown = Math.max(1, Math.floor((gridMaxBodyHeight - frame) / input.rowHeight));
  return { domLayout: 'normal', height: frame + shown * input.rowHeight };
}
