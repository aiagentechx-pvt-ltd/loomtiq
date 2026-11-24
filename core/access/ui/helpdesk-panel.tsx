import { useEffect, useRef, useState } from 'react';
import { Button, EntityDrawer } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { inAppClick } from './my-tickets-screen';
import { RaiseTicketForm, type SupportModuleChoice } from './raise-ticket-form';
import type { SupportApi, Ticket } from './support-api';

export interface HelpdeskPanelProps {
  open: boolean;
  api: SupportApi;
  modules: readonly SupportModuleChoice[];
  defaultModule?: string;
  requestId?: string;
  /** The panel has closed; the host puts focus back on Helpdesk. */
  onClose: () => void;
  /** A ticket was raised, for the host to read its count again. */
  onRaised?: (ticket: Ticket) => void;
  /** My tickets, offered once a ticket is raised. Left out for someone who cannot read tickets. */
  myTickets?: { href: string; open: () => void };
}

/**
 * "Raise a ticket" from the footer Helpdesk menu: the raise form in a side panel, then the
 * new ticket's number. Closing with anything typed asks first, through the form's discard guard.
 */
export function HelpdeskPanel({
  open,
  api,
  modules,
  defaultModule,
  requestId,
  onClose,
  onRaised,
  myTickets,
}: HelpdeskPanelProps) {
  const t = useMessages();
  const [raised, setRaised] = useState<Ticket | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const confirmation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (raised) {
      confirmation.current?.focus();
    }
  }, [raised]);

  const close = () => {
    setLeaving(false);
    setRaised(null);
    onClose();
  };
  const requestClose = () => {
    if (dirty && !raised) {
      setLeaving(true);
      return;
    }
    close();
  };

  return (
    <EntityDrawer
      open={open}
      mode="create"
      readOnly
      titleKey="support.view.raise"
      onClose={requestClose}
    >
      {raised ? (
        <div ref={confirmation} tabIndex={-1} role="status">
          <p>{t('support.raised', { number: raised.number })}</p>
          <p>{t('support.raisedNext')}</p>
          {myTickets ? (
            <p>
              <a
                href={myTickets.href}
                onClick={(event) =>
                  inAppClick(event, () => {
                    close();
                    myTickets.open();
                  })
                }
              >
                {t('support.viewMine')}
              </a>
            </p>
          ) : null}
          <Button onClick={() => setRaised(null)}>{t('support.raiseAnother')}</Button>
        </div>
      ) : null}
      {/* Kept mounted (and empty) after raising, so "Raise another" starts a fresh form. */}
      <div hidden={raised !== null}>
        {open ? (
          <RaiseTicketForm
            api={api}
            modules={modules}
            defaultModule={defaultModule}
            requestId={requestId}
            onDirtyChange={setDirty}
            onRaised={(ticket) => {
              setRaised(ticket);
              onRaised?.(ticket);
            }}
            leaving={leaving}
            onLeavingStay={() => setLeaving(false)}
            onLeavingLeave={close}
          />
        ) : null}
      </div>
    </EntityDrawer>
  );
}
