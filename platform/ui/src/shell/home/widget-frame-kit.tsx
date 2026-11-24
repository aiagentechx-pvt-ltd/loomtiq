import type { MenuProps } from 'antd';
import type { DragEvent } from 'react';
import { sizeOf, widgetSizes, type WidgetSize, type WidgetSpan } from './model';
import type { WidgetArrange, WidgetDrag } from './widget-frame';

const sizeKeys: readonly WidgetSize[] = ['small', 'medium', 'large', 'full'];

export function arrangeMenu(
  arrange: WidgetArrange,
  options: {
    sizes: boolean;
    span: WidgetSpan;
    sizeLabel: string;
    earlierLabel: string;
    laterLabel: string;
    sizeOfLabel: (size: WidgetSize) => string;
    onClose: () => void;
    onRefocus: () => void;
  },
): MenuProps {
  const sizeItems = options.sizes
    ? [
        {
          type: 'group' as const,
          key: 'size',
          label: options.sizeLabel,
          children: sizeKeys.map((size) => ({
            key: size,
            label: options.sizeOfLabel(size),
          })),
        },
        { type: 'divider' as const },
      ]
    : [];
  return {
    selectable: true,
    selectedKeys: options.sizes ? [sizeOf(options.span)] : [],
    items: [
      ...sizeItems,
      { key: 'earlier', label: options.earlierLabel, disabled: !arrange.canMoveEarlier },
      { key: 'later', label: options.laterLabel, disabled: !arrange.canMoveLater },
    ],
    onClick: ({ key }) => {
      options.onClose();
      // After this key event ends: focused now, the Enter that chose the item would also
      // press the trigger and open the menu again.
      window.setTimeout(options.onRefocus);
      if (key === 'earlier' || key === 'later') {
        arrange.onMove(key);
        return;
      }
      if (key in widgetSizes) {
        arrange.onSize(widgetSizes[key as WidgetSize]);
      }
    },
  };
}

export function tileDragProps(drag: WidgetDrag | undefined, widgetId: string) {
  if (!drag) {
    return {};
  }
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = 'move';
      // Firefox starts a drag only with data set.
      event.dataTransfer.setData('text/plain', widgetId);
      drag.onStart();
    },
    onDragEnter: (event: DragEvent) => {
      event.preventDefault();
      drag.onEnter();
    },
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      drag.onDrop();
    },
    onDragEnd: drag.onEnd,
  };
}

export function homeTileClass(drag: WidgetDrag | undefined): string {
  return [
    'lq-home-tile',
    drag ? 'lq-home-tile--movable' : '',
    drag?.dragging ? 'lq-home-tile--dragging' : '',
    drag?.over && !drag.dragging ? 'lq-home-tile--drop' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function cardBodyStyles(
  flush: boolean | undefined,
  paddingMD: number,
  borderRadiusLG: number,
) {
  if (flush) {
    return {
      padding: 0,
      overflow: 'hidden' as const,
      borderRadius: `0 0 ${borderRadiusLG}px ${borderRadiusLG}px`,
    };
  }
  return { padding: `0 ${paddingMD}px ${paddingMD}px` };
}
