import { formatDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import type { InspectionStandard, InspectionUnitView, Score } from '@loomtiq/contracts';
import { FactList, SectionCard, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { verdictLook } from './verdict-look';

/** Language of the digit grouping until the branch language is available to screens. */
const DISPLAY_LOCALE = 'en';

interface CharacteristicResultCardProps {
  unit: InspectionUnitView;
  unitLabel: string;
  standard: InspectionStandard;
}

type Measure = Score['measures'][number];

function labelOf(entries: readonly { code: string; label: string }[], code: string): string {
  return entries.find((entry) => entry.code === code)?.label ?? code;
}

/** Every figure of the unit; one outside its limits also names the limit it is outside. */
function Figures({ score, standard }: { score: Score; standard: InspectionStandard }) {
  const t = useMessages();
  const look = verdictLook[score.verdict];

  function figureText(measure: Measure): string {
    const figure = formatDecimal(measure.value, DISPLAY_LOCALE, measure.decimals);
    return measure.limit === null
      ? figure
      : t('inspection.characteristics.result.outside', {
          figure,
          limit: plainString(parseDecimal(measure.limit)),
        });
  }

  return (
    <>
      <div>
        <StatusChip tone={look.tone} shape={look.shape}>
          {t(look.key)}
        </StatusChip>
      </div>
      <FactList
        entries={score.measures.map((measure) => ({
          key: measure.code,
          label: labelOf(standard.measures, measure.code),
          value: figureText(measure),
        }))}
      />
    </>
  );
}

/** The server's verdict and figures for the unit, or what is still needed before there is one. */
export function CharacteristicResultCard({
  unit,
  unitLabel,
  standard,
}: CharacteristicResultCardProps) {
  const t = useMessages();
  const { score, missingCharacteristics } = unit;
  const missingNames = missingCharacteristics
    .map((code) => labelOf(standard.characteristics, code))
    .join(', ');
  return (
    <SectionCard title={t('inspection.characteristics.result.title', { unitLabel })}>
      {missingNames === '' && score !== null ? (
        <Figures score={score} standard={standard} />
      ) : (
        <p role="status">
          {missingNames === ''
            ? t('inspection.capture.result.waiting')
            : t('inspection.capture.result.missing', { names: missingNames })}
        </p>
      )}
    </SectionCard>
  );
}
