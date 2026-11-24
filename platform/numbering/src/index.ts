export { NumberingError, type NumberingErrorCode } from './domain/errors';
export {
  parseTemplate,
  renderTemplate,
  type ParsedTemplate,
  type RenderContext,
  type TemplatePart,
} from './domain/template';
export {
  allocate,
  allocateBlock,
  saveSeries,
  seedFromImported,
  type AllocatedNumber,
  type RenderCodes,
  type SaveSeriesInput,
  type SeriesKey,
} from './application/series';
