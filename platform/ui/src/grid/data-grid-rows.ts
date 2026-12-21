import { useCallback, useMemo } from 'react';
import type { GetRowClass, RowClassParams, RowClassRules } from 'ag-grid-community';

export function useGridRowPresentation<T>(input: {
  highlightRowId?: string | undefined;
  rowClassRulesProp: RowClassRules<T> | undefined;
  getRowClassProp: GetRowClass<T> | undefined;
  totalsPinned: boolean;
}) {
  const rowClassRules = useMemo((): RowClassRules<T> | undefined => {
    const rules: RowClassRules<T> = { ...input.rowClassRulesProp };
    if (input.highlightRowId) {
      rules['lq-grid-row-highlight'] = (params: RowClassParams<T>) =>
        params.node.rowPinned == null && params.node.id === input.highlightRowId;
    }
    if (input.totalsPinned) {
      rules['lq-grid-row-totals'] = (params: RowClassParams<T>) =>
        params.node.rowPinned === 'bottom';
    }
    return Object.keys(rules).length > 0 ? rules : undefined;
  }, [input.highlightRowId, input.rowClassRulesProp, input.totalsPinned]);

  const { getRowClassProp } = input;
  const getRowClass = useCallback(
    (params: RowClassParams<T>) => {
      if (!getRowClassProp) {
        return '';
      }
      const fromProp = getRowClassProp(params);
      if (!fromProp) {
        return '';
      }
      return Array.isArray(fromProp) ? fromProp.join(' ') : fromProp;
    },
    [getRowClassProp],
  );

  return {
    rowClassRules,
    getRowClass: getRowClassProp ? getRowClass : undefined,
  };
}
