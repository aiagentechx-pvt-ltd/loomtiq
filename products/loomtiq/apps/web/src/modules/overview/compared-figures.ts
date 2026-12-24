import type { CountMeasures, QualityMeasures, ReceivingMeasures } from '@loomtiq/contracts';
import { tenthsOfHours, tenthsOfPercent } from './measure-text';

/** A figure of the period and of the one before it, in whole tenths. Null when there was nothing to measure. */
export interface ComparedFigure {
  current: number | null;
  previous: number | null;
}

export function dockToStockHours({ dockToStock }: ReceivingMeasures): ComparedFigure {
  return {
    current: tenthsOfHours(dockToStock.current.medianMinutes),
    previous: tenthsOfHours(dockToStock.previous.medianMinutes),
  };
}

export function sameDayShare({ confirmedSameDay }: ReceivingMeasures): ComparedFigure {
  const { current, previous } = confirmedSameDay;
  return {
    current: tenthsOfPercent(current.sameDay, current.confirmed),
    previous: tenthsOfPercent(previous.sameDay, previous.confirmed),
  };
}

export function firstPassShare({ firstPass }: QualityMeasures): ComparedFigure {
  const { current, previous } = firstPass;
  return {
    current: tenthsOfPercent(current.passed, current.decided),
    previous: tenthsOfPercent(previous.passed, previous.decided),
  };
}

export function recordAccuracyShare({ accuracy }: CountMeasures): ComparedFigure {
  const { current, previous } = accuracy;
  return {
    current: tenthsOfPercent(current.matchedLines, current.countedLines),
    previous: tenthsOfPercent(previous.matchedLines, previous.countedLines),
  };
}
