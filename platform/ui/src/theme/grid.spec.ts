import { describe, expect, it } from 'vitest';
import { gridBodyLayout, gridMaxBodyHeight, gridParams } from './grid';
import { loomtiqTheme } from './palette';

describe('gridParams', () => {
  it('light compact uses the compact metrics and light palette', () => {
    const p = gridParams('light', 'compact');
    expect(p.rowHeight).toBe(36);
    expect(p.headerHeight).toBe(40);
    expect(p.cellHorizontalPadding).toBe(16);
    expect(p.backgroundColor).toBe('#FFFFFF');
    expect(p.accentColor).toBe('#146F7E');
    expect(p.browserColorScheme).toBe('light');
  });

  it('dark comfortable uses the comfortable metrics and dark palette', () => {
    const p = gridParams('dark', 'comfortable');
    // The C1–C3 canvas sizes.
    expect(p.rowHeight).toBe(44);
    expect(p.headerHeight).toBe(36);
    expect(p.fontSize).toBe(14);
    expect(p.headerBackgroundColor).toBe('#0B5A70');
    expect(p.rowHoverColor).toBe('#334B50');
    expect(p.backgroundColor).toBe('#192C30');
    expect(p.foregroundColor).toBe('#EAF2F3');
    expect(p.browserColorScheme).toBe('dark');
  });

  it('KIT-12a TC1 draws the grid header in the table header fill and white text in both schemes', () => {
    expect(gridParams('light', 'comfortable').headerBackgroundColor).toBe('#00789B');
    expect(gridParams('dark', 'comfortable').headerBackgroundColor).toBe('#0B5A70');
    for (const scheme of ['light', 'dark'] as const) {
      expect(gridParams(scheme, 'comfortable').headerTextColor).toBe('#FFFFFF');
      expect(gridParams(scheme, 'comfortable').headerColumnResizeHandleColor).toBe(
        loomtiqTheme[scheme].tableHeader.idle,
      );
    }
  });

  it('spacious uses the spacious metrics in both schemes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      const p = gridParams(scheme, 'spacious');
      expect(p.rowHeight).toBe(56);
      expect(p.headerHeight).toBe(52);
    }
  });

  it("takes a screen's own row and header height, so cell text centres in the row", () => {
    const p = gridParams('light', 'compact', { rowHeight: 52, headerHeight: 44 });
    expect(p.rowHeight).toBe(52);
    expect(p.headerHeight).toBe(44);
    expect(gridParams('light', 'compact', {}).rowHeight).toBe(36);
    // A short auto-height grid is as tall as its rows, not AG Grid's 150px floor.
    expect(p.autoHeightMinBodyHeight).toBe(52);
  });

  it('fits a short page to its rows and scrolls a long one inside the cap', () => {
    const geometry = { rowHeight: 52, headerHeight: 40 };
    expect(gridBodyLayout({ ...geometry, rowCount: 6, infinite: false })).toEqual({
      domLayout: 'autoHeight',
    });
    // Capped at whole rows, so no row is cut through.
    const capped = gridBodyLayout({ ...geometry, rowCount: 25, infinite: false });
    expect(capped).toEqual({ domLayout: 'normal', height: 40 + 7 * 52 + 2 });
    expect(40 + 7 * 52 + 2).toBeLessThanOrEqual(gridMaxBodyHeight);
    expect(gridBodyLayout({ ...geometry, rowCount: 8, infinite: false })).toEqual(capped);
    expect(gridBodyLayout({ ...geometry, rowCount: 0, infinite: true })).toEqual({
      domLayout: 'normal',
      height: '100%',
    });
  });
});
