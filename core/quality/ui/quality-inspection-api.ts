import type {
  captureResultSchema,
  FinishInspectionInput,
  FinishUnitInput,
  InspectionRun,
  InspectionSetup,
  RecordCharacteristicResultInput,
  RecordDefectInput,
  RemoveSampleUnitInput,
  RemoveSampleUnitResult,
  StandardLimits,
  StartInspectionInput,
  StartInspectionResult,
  VoidResultLineInput,
} from '@loomtiq/contracts';
import type { z } from 'zod';
import type { DecisionFailure } from './quality-read-api';

export type InspectionOutcome<Result> =
  { ok: true; result: Result } | { ok: false; failure: DecisionFailure };

export type CaptureResult = z.infer<typeof captureResultSchema>;
export type StartOutcome = InspectionOutcome<StartInspectionResult>;
export type CaptureOutcome = InspectionOutcome<CaptureResult>;
export type RemovalOutcome = InspectionOutcome<RemoveSampleUnitResult>;

/** A stored photo, before a defect names it. */
export interface StoredPhoto {
  id: string;
  name: string;
}

/**
 * The inspection screens talk to this port. A refusal comes back as a failure with the server's
 * message. A read that fails, and a send that was not judged, throw.
 */
export interface QualityInspectionApi {
  /** The standards, severity classes, zones and defects the inspector may choose from. */
  setup(): Promise<InspectionSetup>;
  /**
   * The limits in force for a standard whose method has a limits page. Null when the standard has
   * none. Absent where the host does not read limits.
   */
  limits?(standardCode: string): Promise<StandardLimits | null>;
  startInspection(command: StartInspectionInput): Promise<StartOutcome>;
  /** Null when the request has no inspection yet. */
  run(requestId: string): Promise<InspectionRun | null>;
  recordResult(command: RecordCharacteristicResultInput): Promise<CaptureOutcome>;
  recordDefect(command: RecordDefectInput): Promise<CaptureOutcome>;
  voidLine(command: VoidResultLineInput): Promise<CaptureOutcome>;
  finishUnit(command: FinishUnitInput): Promise<CaptureOutcome>;
  /** Stores one photo, which a defect then names by its id. Absent where photos cannot be stored. */
  uploadPhoto?(file: File): Promise<InspectionOutcome<StoredPhoto>>;
  /** Takes a unit out of the sample, and answers with the unit that joined in its place. */
  removeSampleUnit(command: RemoveSampleUnitInput): Promise<RemovalOutcome>;
  /** Answers with the request's new version and state, like a start. */
  finishInspection(command: FinishInspectionInput): Promise<StartOutcome>;
}
