import {
  createContext,
  useCallback,
  useContext,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';

type MasterDetailRegistration = {
  registerPanel: (panel: { focusHeading: () => void } | null) => void;
};

const MasterDetailRegistrationContext = createContext<MasterDetailRegistration | null>(null);

export type MasterDetailHandle = {
  focusPanelHeading: () => void;
};

/**
 * A list or table on the left and the open record on the right in one flat card. Under 760px the
 * detail stacks below the list. Put a `MasterDetailList` and a `MasterDetailPanel` inside it.
 * The page header and its actions stay outside, with the screen.
 */
export function MasterDetail({
  children,
  className,
  hidden,
  ref,
}: {
  children: ReactNode;
  /** A screen hook for its own layout, such as a scoped width on the list. */
  className?: string;
  /** Hides the card but keeps it mounted, so a list inside it keeps its state. */
  hidden?: boolean;
  ref?: Ref<MasterDetailHandle>;
}) {
  const panelApi = useRef<{ focusHeading: () => void } | null>(null);
  const pendingPanelFocus = useRef(false);
  const registerPanel = useCallback((panel: { focusHeading: () => void } | null) => {
    panelApi.current = panel;
    if (panel && pendingPanelFocus.current) {
      pendingPanelFocus.current = false;
      panel.focusHeading();
    }
  }, []);
  useImperativeHandle(ref, () => ({
    focusPanelHeading: () => {
      if (panelApi.current) {
        pendingPanelFocus.current = false;
        panelApi.current.focusHeading();
      } else {
        pendingPanelFocus.current = true;
      }
    },
  }));
  const registration = useMemo(() => ({ registerPanel }), [registerPanel]);
  const classes = ['lq-master-detail', className].filter(Boolean).join(' ');
  return (
    <MasterDetailRegistrationContext.Provider value={registration}>
      <div className={classes} hidden={hidden}>
        {children}
      </div>
    </MasterDetailRegistrationContext.Provider>
  );
}

/** The list or table to choose from; typically a plan table card or a data grid. */
export function MasterDetailList({ children }: { children: ReactNode }) {
  return <div className="lq-master-detail-list">{children}</div>;
}

/**
 * The record on view, named for a screen reader by its heading. Escape calls `onClose` so the
 * screen can return focus to the list row.
 */
export function MasterDetailPanel({
  headingId,
  ariaLabelledBy,
  onClose,
  children,
}: {
  /** Id of the visible heading inside the panel; used for focus and as the default label id. */
  headingId: string;
  /** When the label comes from another element, such as a title row wrapper. */
  ariaLabelledBy?: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const registration = useContext(MasterDetailRegistrationContext);
  const labelledBy = ariaLabelledBy ?? headingId;

  const focusHeading = useCallback(() => {
    const element = document.getElementById(headingId);
    if (!(element instanceof HTMLElement)) {
      return;
    }
    if (!element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
    }
    element.focus();
  }, [headingId]);

  useLayoutEffect(() => {
    registration?.registerPanel({ focusHeading });
    return () => registration?.registerPanel(null);
  }, [focusHeading, registration]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && onClose) {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  return (
    <section className="lq-master-detail-panel" aria-labelledby={labelledBy} onKeyDown={onKeyDown}>
      {children}
    </section>
  );
}
