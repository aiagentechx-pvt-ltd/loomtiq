import { permissionKey } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import type { ScopeResolver } from '@loomtiq/tenancy';
import {
  applyItemChange,
  changeStatusCommand,
  lockStockToChangeStatus,
  readItemsKeptInUnits,
  readItemsTrackedByLot,
  readLocationsByIds,
  readShortStock,
  readUncoveredStock,
  readStockKeyLocationType,
  readStockKeyPlaces,
  receiveStockCommand,
  stockCountApprove,
  type AllocationPolicyPack,
  type CountAwaitingReview,
  type InventoryHttpPorts,
  type PlaceZonesPack,
  type StockCountPack,
  transferCommand,
  type TrackingDefinitions,
} from '@loomtiq/inventory';
import { findGateArrivals, type GatePorts, type VehicleArrival } from '@loomtiq/gate';
import {
  ItemChangeListeners,
  readItemsByCodes,
  readPartiesByCodes,
  readPartiesByIds,
} from '@loomtiq/master-data';
import { companyIdOfBranch, readBranch, type OrgCaller } from '@loomtiq/org';
import { noteRequestIssued, type ProductionPorts } from '@loomtiq/production';
import {
  goodsReceiptSave,
  readExpectedReceiptsByIds,
  type PackageType,
  type PackageWeightRules,
  type PurchasingPorts,
  type WordedReason,
} from '@loomtiq/purchasing';
import {
  confirmRelease,
  createInspectionRequestCommand,
  inspectionMoveSave,
  readReceiptReleases,
  type InspectionRequested,
  type QualityPorts,
  type ScoringRegistry,
} from '@loomtiq/quality';
import { isActiveUnit, readUnitCodes, readUnitsByCodes } from '@loomtiq/reference';
import type { LabellingPorts } from '@loomtiq/labelling';
import type { ShippingPorts } from '@loomtiq/shipping';
import { GroupRegistry, type SettingsDeps } from '@loomtiq/settings';
import { holdReasonPorts } from './hold-reasons';
import { itemLookup, lookupVariants } from './named-items';
import { checkPackageAttributes } from './package-attributes';
import { DEFAULT_EDITION, type Edition } from './edition';
import { loadItemDefinitions, type LoadedItemDefinitions } from './item-definitions';
import { editionScoringMethods } from './edition-modules';
import {
  loadAllocationPolicy,
  loadPackageTypes,
  loadStockStates,
  loadPackageIssueReasons,
  loadPackageWeightRules,
  loadPlaceZones,
  loadStockCountRules,
  loadTrackingDefinitions,
  type ResolvedStockStates,
} from './pack-source';
import { loadQualityPack, type ResolvedQualityPack } from './quality-pack';
import { loadRestClosureReasons } from './rest-closure-pack-source';
import { loadPlaceZoneLabels } from './place-zone-labels';
import { measuredAttributesPort } from './measured-attributes';
import { labellingPorts, type LabellingHostInput } from './labelling-ports';
import { productionPorts } from './production-ports';
import { receivingFindingsPort } from './receiving-findings';
import { shippingPorts } from './shipping-ports';
import { loadStockHealthRules } from './stock-health-rules';
import { readEntryDecimals, readEntryDecimalsOrUnitList } from './unit-ports';
import { branchTodayInTransaction } from '../business-date';
import type { FloorPushEvent } from '../push/floor-push';
import { pushQuietly } from '../push/push-quietly';
import { declaredGroups } from '../settings/groups';
import { orgHierarchy } from '../settings/org-hierarchy';
import { shelfLifeRulesPort } from '../settings/shelf-life';
import {
  selectStandardsWithLimits,
  tenantLimitsPort,
  type StandardWithLimits,
} from '../settings/standard-limits';

export interface ModulePortsInput {
  readonly db: AppDatabase;
  readonly resolver: ScopeResolver;
  /** The edition the host runs. Left out, the default one. */
  readonly edition?: Edition;
  /** Tells the people who act on a floor event (`createFloorPush`). Left out, nobody is told. */
  readonly floorPush?: (event: FloorPushEvent) => Promise<void>;
  /** The printing settings: the allowed networks and, in a test, a fake sender. */
  readonly labelling?: Omit<LabellingHostInput, 'edition'>;
}

export interface ModulePorts {
  readonly inventory: InventoryHttpPorts;
  readonly purchasing: PurchasingPorts;
  readonly gate: GatePorts;
  readonly quality: QualityPorts;
  readonly shipping: ShippingPorts;
  readonly production: ProductionPorts;
  readonly labelling: LabellingPorts;
  readonly itemListeners: ItemChangeListeners;
  readonly itemDefinitions: LoadedItemDefinitions;
  readonly settings: SettingsDeps;
  readonly standardsWithLimits: readonly StandardWithLimits[];
  /** The method keys of the loaded standards, each once. Empty when the pack has no standards. */
  readonly scoringMethodsInUse: readonly string[];
  readonly isActiveUnit: typeof isActiveUnit;
}

/** Builds the three module port objects and the master-data item listener wiring. */
export function buildModulePorts(input: ModulePortsInput): ModulePorts {
  const edition = input.edition ?? DEFAULT_EDITION;
  const packRoot = edition.industry.root;
  const stockStates = loadStockStates(packRoot);
  const trackingDefinitions = loadTrackingDefinitions(packRoot);
  const allocationPolicy = loadAllocationPolicy(packRoot);
  const placeZones = loadPlaceZones(packRoot);
  const placeZoneLabels = placeZones && loadPlaceZoneLabels(placeZones, packRoot);
  const packageWeightRules = loadPackageWeightRules(packRoot);
  const scoringMethods = editionScoringMethods(edition);
  const qualityPack = loadQualityPack(scoringMethods, packRoot);
  const standards = qualityPack?.standards ?? [];
  const standardsWithLimits = selectStandardsWithLimits(standards, scoringMethods);
  const settings = {
    registry: new GroupRegistry(declaredGroups(standardsWithLimits)),
    hierarchy: orgHierarchy,
  };
  const inventory = inventoryPorts({
    stockStates,
    trackingDefinitions,
    allocationPolicy,
    stockCountRules: loadStockCountRules(packRoot),
    placeZones,
    placeZoneLabels,
    packRoot,
    floorPush: input.floorPush,
    settings,
  });
  const quality = qualityPorts(inventory, {
    packageWeightRules,
    floorPush: input.floorPush,
    scoringMethods,
    qualityPack,
    settings,
  });
  const purchasing = purchasingPorts(input, {
    inventory,
    quality,
    packageWeightRules,
    packageIssueReasons: loadPackageIssueReasons(packRoot),
    packageTypes: loadPackageTypes(trackingDefinitions, packRoot),
  });
  const itemListeners = new ItemChangeListeners();
  itemListeners.register(applyItemChange);
  return {
    inventory,
    purchasing,
    gate: gatePorts(input.floorPush),
    quality,
    shipping: shippingPorts(inventory, shelfLifeRulesPort(settings)),
    production: productionPorts({ inventory, quality }, edition),
    labelling: labellingPorts({ ...input.labelling, edition }, purchasing),
    itemListeners,
    itemDefinitions: loadItemDefinitions(packRoot),
    settings,
    standardsWithLimits,
    scoringMethodsInUse: selectScoringMethodKeys(standards),
    isActiveUnit,
  };
}

function selectScoringMethodKeys(standards: ResolvedQualityPack['standards']): readonly string[] {
  return [...new Set(standards.map(({ standard }) => standard.scoringMethodKey))];
}

interface InventoryPortSetup {
  readonly floorPush: ModulePortsInput['floorPush'];
  readonly stockStates: ResolvedStockStates;
  readonly trackingDefinitions: TrackingDefinitions;
  readonly allocationPolicy: AllocationPolicyPack | undefined;
  readonly stockCountRules: StockCountPack | undefined;
  readonly placeZones: PlaceZonesPack | undefined;
  readonly placeZoneLabels: Readonly<Record<string, string>> | undefined;
  readonly packRoot: string;
  readonly settings: SettingsDeps;
}

/** The people who approve stock counts at a branch hear when a count waits for review. */
const COUNT_REVIEW_PERMISSION = permissionKey(stockCountApprove);

function inventoryPorts(setup: InventoryPortSetup): InventoryHttpPorts {
  const {
    stockStates,
    trackingDefinitions,
    allocationPolicy,
    stockCountRules,
    placeZones,
    placeZoneLabels,
    packRoot,
    floorPush,
    settings,
  } = setup;
  const stockHealthRules = loadStockHealthRules(packRoot);
  return {
    ...(floorPush && {
      countAwaitingReview: (count: CountAwaitingReview) =>
        pushQuietly(
          floorPush({
            tenantId: count.tenantId,
            branchId: count.branchId,
            permissionKey: COUNT_REVIEW_PERMISSION,
            eventKey: 'count_awaiting_review',
            eventId: count.stockCountId,
            variables: { number: count.number },
            screen: 'inventory.count-review',
          }),
          `stock count ${count.stockCountId}`,
        ),
    }),
    confirmRelease,
    requestIssued: noteRequestIssued,
    unitCodes: readUnitCodes,
    entryDecimals: readEntryDecimalsOrUnitList,
    companyOfBranch: companyIdOfBranch,
    branchToday: branchTodayInTransaction(),
    shelfLifeRules: shelfLifeRulesPort(settings),
    stockStates: () => stockStates,
    trackingDefinitions: () => trackingDefinitions,
    ...(allocationPolicy ? { allocationPolicy: () => allocationPolicy } : {}),
    ...(stockCountRules ? { stockCountRules: () => stockCountRules } : {}),
    ...(placeZones ? { placeZones: () => placeZones } : {}),
    ...(placeZoneLabels ? { placeZoneLabels: () => placeZoneLabels } : {}),
    ...holdReasonPorts(packRoot),
    ...(stockHealthRules ? { stockHealth: () => stockHealthRules } : {}),
  };
}

function purchasingPorts(
  input: ModulePortsInput,
  wired: {
    readonly inventory: InventoryHttpPorts;
    readonly quality: QualityPorts;
    readonly packageWeightRules: PackageWeightRules | undefined;
    readonly packageIssueReasons: readonly WordedReason[] | undefined;
    readonly packageTypes: readonly PackageType[];
  },
): PurchasingPorts {
  const { inventory, quality, packageWeightRules, packageIssueReasons, packageTypes } = wired;
  const restClosureReasons = loadRestClosureReasons(
    (input.edition ?? DEFAULT_EDITION).industry.root,
  );
  const packages = { packageTypes, trackingDefinitions: inventory.trackingDefinitions() };
  return {
    packageTypes: () => packageTypes,
    ...(packageWeightRules ? { packageWeightRules: () => packageWeightRules } : {}),
    ...(packageIssueReasons ? { packageIssueReasons: () => packageIssueReasons } : {}),
    ...(restClosureReasons ? { restClosureReasons: () => restClosureReasons } : {}),
    checkPackageAttributes: (typeKey, attributes) =>
      checkPackageAttributes(packages, typeKey, attributes),
    lookupItems: itemLookup(),
    lookupUnits: readUnitsByCodes,
    entryDecimals: readEntryDecimals,
    lookupSuppliers: namedParties,
    lookupItemsByCode: readItemsByCodes,
    lookupSuppliersByCode: readPartiesByCodes,
    lookupLocations: async (tx, ids) => {
      const rows = await readLocationsByIds(tx, ids);
      return new Map(rows.map((row) => [row.id, { id: row.id, code: row.code }]));
    },
    companyOfBranch: async (auth, branchId) => {
      const caller: OrgCaller = { db: input.db, auth, resolver: input.resolver };
      return (await readBranch(caller, branchId)).companyId;
    },
    findGateArrivals,
    findReceiptReleases: readReceiptReleases,
    itemsKeptInUnits: readItemsKeptInUnits,
    itemsTrackedByLot: readItemsTrackedByLot,
    receiveStock: (call) =>
      call.executeNested(
        receiveStockCommand({ branchId: call.branchId, ports: inventory }),
        call.command,
      ),
    createInspectionRequest: (call) =>
      call.executeNested(
        createInspectionRequestCommand({
          branchId: call.branchId,
          companyId: call.companyId,
          ports: quality,
        }),
        call.command,
      ),
  };
}

/** The people who receive goods at a branch hear when a vehicle checks in at its gate. */
const VEHICLE_ARRIVED_PERMISSION = permissionKey(goodsReceiptSave);

function gatePorts(floorPush: ModulePortsInput['floorPush']): GatePorts {
  return {
    ...(floorPush && {
      vehicleArrived: (arrival: VehicleArrival) =>
        floorPush({
          tenantId: arrival.tenantId,
          branchId: arrival.branchId,
          permissionKey: VEHICLE_ARRIVED_PERMISSION,
          eventKey: 'vehicle_arrived',
          eventId: arrival.gateVisitId,
          variables: { vehicle: arrival.vehicleRef },
          screen: 'gate.arrivals',
        }),
    }),
    lookupExpectedReceipts: async (tx, ids) => {
      const rows = await readExpectedReceiptsByIds(tx, ids);
      return new Map(
        rows.map((row) => [
          row.id,
          { id: row.id, number: row.number, status: row.status, branchId: row.branchId },
        ]),
      );
    },
  };
}

/** The people who move material to inspection at a branch hear about each new request. */
const INSPECTION_REQUESTED_PERMISSION = permissionKey(inspectionMoveSave);

function tellInspectors(floorPush: NonNullable<ModulePortsInput['floorPush']>) {
  return (request: InspectionRequested) =>
    pushQuietly(
      floorPush({
        tenantId: request.tenantId,
        branchId: request.branchId,
        permissionKey: INSPECTION_REQUESTED_PERMISSION,
        eventKey: 'inspection_requested',
        eventId: request.requestId,
        variables: { number: request.number },
        screen: 'quality.worklist',
      }),
      `inspection request ${request.requestId}`,
    );
}

function qualityPorts(
  inventory: InventoryHttpPorts,
  setup: {
    readonly packageWeightRules: PackageWeightRules | undefined;
    readonly floorPush: ModulePortsInput['floorPush'];
    readonly scoringMethods: ScoringRegistry;
    readonly qualityPack: ResolvedQualityPack | undefined;
    readonly settings: SettingsDeps;
  },
): QualityPorts {
  const { packageWeightRules, floorPush, scoringMethods, qualityPack, settings } = setup;
  return {
    scoringMethods,
    tenantLimits: tenantLimitsPort(settings),
    ...(qualityPack && {
      standards: () => qualityPack.standards,
      defectCatalogue: () => qualityPack.defectCatalogue,
    }),
    ...(floorPush && { inspectionRequested: tellInspectors(floorPush) }),
    lookupItems: itemLookup(),
    lookupVariants,
    lookupSuppliers: namedParties,
    lookupStockLocationType: readStockKeyLocationType,
    changeStockStatus: (call) =>
      call.executeNested(
        changeStatusCommand({
          branchId: call.branchId,
          ports: inventory,
          quantitiesAlreadyChecked: true,
          // Quality's decision is written in this same transaction, so it cannot be read back yet.
          releaseAlreadyDecided: true,
        }),
        call.command,
      ),
    lockStockToReject: lockStockToChangeStatus,
    findUncoveredStock: (tx, branchId, movedKeys) =>
      readUncoveredStock(tx, { branchId, ports: inventory }, movedKeys),
    findShortStock: (tx, branchId, movedKeys) =>
      readShortStock(tx, { branchId, ports: inventory }, movedKeys),
    transferStock: (call) =>
      call.executeNested(
        transferCommand({
          branchId: call.branchId,
          ports: inventory,
          quantitiesAlreadyChecked: true,
        }),
        call.command,
      ),
    lookupStockPlaces: readStockKeyPlaces,
    recordMeasuredAttributes: measuredAttributesPort(inventory),
    companyOfBranch: companyIdOfBranch,
    receivingFindings: receivingFindingsPort(packageWeightRules),
  };
}

async function namedParties(tx: AppDatabase, ids: readonly string[]) {
  const rows = await readPartiesByIds(tx, ids);
  return new Map(
    rows.map((row) => [row.id, { id: row.id, code: row.code, name: row.name, active: row.active }]),
  );
}
