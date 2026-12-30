import type { Quantity, SupplierClaim } from '@loomtiq/contracts';
import { formatPlainDate, quantityText, Stack, TextField, unitSymbol } from '@loomtiq/ui/form';
import { useMessages, type translate } from '@loomtiq/ui/shell';
import { withReplacement } from './claim-replacement-logic';
import { kindWords } from './discrepancy-words';
import { rowName, type LineCellProps } from './receiving-line-cells';
import { claimSourceText } from './supplier-claim-words';

/** The claim as its field names it; one that was settled since the draft was saved is only said to be closed. */
function claimText(claim: SupplierClaim | undefined, t: typeof translate): string {
  if (claim === undefined) return t('purchasing.receiving.claims.noLongerOpen');
  return t('purchasing.receiving.claims.claim', {
    source: claimSourceText(claim, t),
    date: formatPlainDate(claim.claimedOn),
    kind: t(kindWords[claim.kind]),
    open: quantityText(claim.openQuantity),
  });
}

/** How much can still be claimed as short, next to the earlier claims. */
export function claimableText(claimable: Quantity, t: typeof translate): string {
  return t('purchasing.receiving.claims.claimable', { claimable: quantityText(claimable) });
}

/** "These goods replace claim …": a quantity for each earlier claim of the order line. */
export function ClaimReplacements({
  line,
  claimable,
  onChange,
}: LineCellProps & { claimable: string | null }) {
  const t = useMessages();
  const { openClaims, replacesClaims, expectedQuantity } = line;
  const { unit } = expectedQuantity;
  const claimIds = new Set([...openClaims, ...replacesClaims].map(claimIdOf));
  return (
    <section aria-label={t('purchasing.receiving.claims.for', { row: rowName(line, t) })}>
      <Stack gap="small">
        <strong>{t('purchasing.receiving.claims.title')}</strong>
        <div className="lq-form-grid">
          {[...claimIds].map((claimId) => (
            <TextField
              key={claimId}
              name={`replaces-${claimId}`}
              label={claimText(
                openClaims.find(({ id }) => id === claimId),
                t,
              )}
              suffix={unitSymbol(unit)}
              inputMode="decimal"
              value={
                replacesClaims.find((replaced) => replaced.claimId === claimId)?.quantityValue ?? ''
              }
              onChange={(quantityValue) => onChange(withReplacement(line, claimId, quantityValue))}
            />
          ))}
        </div>
        {claimable === null ? null : (
          <p className="lq-field-hint">{claimableText({ value: claimable, unit }, t)}</p>
        )}
      </Stack>
    </section>
  );
}

function claimIdOf(named: { id: string } | { claimId: string }): string {
  return 'claimId' in named ? named.claimId : named.id;
}
