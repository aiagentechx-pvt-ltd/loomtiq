import {
  handlingUnitPaths,
  moveHandlingUnitsResultSchema,
  nestHandlingUnitResultSchema,
  packResultSchema,
  placeResultSchema,
  recordAttributesResultSchema,
  trackingCommandPaths,
  trackingDimensionsResultSchema,
  type ChangeHandlingUnitStatusCommand,
  type MoveHandlingUnitsCommand,
  type MoveHandlingUnitsResult,
  type NestHandlingUnitCommand,
  type NestHandlingUnitResult,
  type PackCommand,
  type PackResult,
  type PlaceResult,
  type RecordAttributesCommand,
  type RecordAttributesResult,
  type ShipHandlingUnitsCommand,
  type SetTrackingDimensionsInput,
  type TrackingDimensionsResult,
  type UnpackCommand,
} from '@loomtiq/contracts';
import { postCommand } from './http-inventory-command-api';

/** The handling-unit and tracking commands, for the screens and the floor app. */
export interface HandlingUnitApi {
  setTrackingDimensions(command: SetTrackingDimensionsInput): Promise<TrackingDimensionsResult>;
  recordAttributes(command: RecordAttributesCommand): Promise<RecordAttributesResult>;
  pack(command: PackCommand): Promise<PackResult>;
  unpack(command: UnpackCommand): Promise<PlaceResult>;
  putAwayUnits(command: MoveHandlingUnitsCommand): Promise<MoveHandlingUnitsResult>;
  transferUnits(command: MoveHandlingUnitsCommand): Promise<MoveHandlingUnitsResult>;
  /** Holds whole units for a reason, or releases what a person held in them. */
  changeUnitStatus(command: ChangeHandlingUnitStatusCommand): Promise<MoveHandlingUnitsResult>;
  issueUnitsToProduction(command: MoveHandlingUnitsCommand): Promise<MoveHandlingUnitsResult>;
  returnUnitsFromProduction(command: MoveHandlingUnitsCommand): Promise<MoveHandlingUnitsResult>;
  shipUnits(command: ShipHandlingUnitsCommand): Promise<MoveHandlingUnitsResult>;
  nest(command: NestHandlingUnitCommand): Promise<NestHandlingUnitResult>;
}

/**
 * Browser client for the handling-unit routes. The shell proxies `/v1` to the api; a refusal
 * comes back as `InventoryCommandFailure` with its code and first field, and an answer that does
 * not judge the command as `CommandNotJudgedError`.
 */
export function httpHandlingUnitApi(fetchImpl: typeof fetch = fetch): HandlingUnitApi {
  const post = <Result>(path: string, command: unknown, parse: (value: unknown) => Result) =>
    postCommand({ fetchImpl, path, command, parse });
  const moveUnits = (path: string, command: MoveHandlingUnitsCommand | ShipHandlingUnitsCommand) =>
    post(path, command, (value) => moveHandlingUnitsResultSchema.parse(value));

  return {
    setTrackingDimensions: (command) =>
      post(trackingCommandPaths.trackingDimensions, command, (value) =>
        trackingDimensionsResultSchema.parse(value),
      ),
    recordAttributes: (command) =>
      post(trackingCommandPaths.attributes, command, (value) =>
        recordAttributesResultSchema.parse(value),
      ),
    pack: (command) =>
      post(handlingUnitPaths.pack, command, (value) => packResultSchema.parse(value)),
    unpack: (command) =>
      post(handlingUnitPaths.unpack, command, (value) => placeResultSchema.parse(value)),
    putAwayUnits: (command) => moveUnits(handlingUnitPaths.putAway, command),
    transferUnits: (command) => moveUnits(handlingUnitPaths.transfer, command),
    issueUnitsToProduction: (command) => moveUnits(handlingUnitPaths.issueToProduction, command),
    returnUnitsFromProduction: (command) =>
      moveUnits(handlingUnitPaths.returnFromProduction, command),
    changeUnitStatus: (command) =>
      post(handlingUnitPaths.changeStatus, command, (value) =>
        moveHandlingUnitsResultSchema.parse(value),
      ),
    shipUnits: (command) => moveUnits(handlingUnitPaths.shipUnits, command),
    nest: (command) =>
      post(handlingUnitPaths.nest, command, (value) => nestHandlingUnitResultSchema.parse(value)),
  };
}
