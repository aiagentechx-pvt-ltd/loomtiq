/**
 * The source document type of a production order. Only the module that owns orders may name it, in a
 * nested command; the public routes refuse it, so nobody posts against an order around its checks
 * (ADR-0039 D1).
 */
export const PRODUCTION_ORDER_DOCUMENT_TYPE = 'production_order';
