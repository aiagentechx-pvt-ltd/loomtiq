import { chartSeriesColours, chartSeriesMarks } from '../src/chart-series';

describe('chart series', () => {
  it('#561 TC2 gives six series, each with its own colour and marker', () => {
    expect(chartSeriesMarks).toHaveLength(6);
    for (const scheme of ['light', 'dark'] as const) {
      expect(new Set(chartSeriesColours[scheme]).size).toBe(6);
    }
    expect(new Set(chartSeriesMarks.map((mark) => mark.marker)).size).toBe(6);
  });

  it('#561 TC2 tells neighbouring series apart by marker and by dash pattern', () => {
    chartSeriesMarks.slice(1).forEach((mark, i) => {
      const previous = chartSeriesMarks[i];
      expect(mark.marker, `series ${i + 2} marker`).not.toBe(previous?.marker);
      expect(mark.dash, `series ${i + 2} dash`).not.toBe(previous?.dash);
    });
  });
});
