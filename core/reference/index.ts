export { ReferenceModule, type ReferenceModuleOptions } from './api/reference.module';
export type { ReferenceCaller, ReferenceWriteDeps } from './application/common';
export {
  createGlobalValue,
  listGlobalLists,
  listGlobalValues,
  loadStandardLists,
  lookupGlobalValues,
  updateGlobalValue,
} from './application/global-master';
export {
  createPlace,
  listPlaces,
  loadPlacePack,
  lookupPlaceLevels,
  lookupPlacePath,
  lookupPlaces,
  updatePlaceRecord,
} from './application/places';
export {
  createConversion,
  createUnitOfMeasure,
  listConversions,
  listUnits,
  loadStandardUnits,
  lookupConversions,
  lookupUnits,
  updateConversionRecord,
  updateUnitOfMeasure,
} from './application/units';
export { isActiveUnit, readUnitCodes, readUnitsByCodes } from './application/unit-lookup';
export type { UnitByCode } from './application/unit-lookup';
export {
  placeChildrenProvider,
  referenceWhereUsedProviders,
  referenceWhereUsedRegistry,
  unitConversionsProvider,
} from './application/where-used';
export {
  globalMasterEdit,
  globalMasterSave,
  globalMasterView,
  permissions,
  placeEdit,
  placeSave,
  placeView,
  unitOfMeasureEdit,
  unitOfMeasureSave,
  unitOfMeasureView,
} from './domain/permissions';
export { moduleName, postgresSchema } from './domain';
export {
  globalList,
  globalValue,
  place,
  placeLevel,
  reference,
  unitConversion,
  unitOfMeasure,
} from './infra/schema';
export { countryPack, type CountryPack } from './packs';
