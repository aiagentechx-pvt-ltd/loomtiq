/** Goes to a page of the app. */
export type OpenPath = (path: string) => void;

/** The nearest list behind each figure of the Executive page. */
export const executivePaths = {
  inbound: '/purchasing/inbound',
  worklist: '/quality/worklist',
  stock: '/inventory/stock',
  stockCounts: '/inventory/counts',
} as const;
