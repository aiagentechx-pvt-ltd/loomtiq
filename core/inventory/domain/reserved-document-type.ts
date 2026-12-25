/**
 * The source document type of a production order. Only the module that owns orders may name it, in a
 * nested command; the public routes refuse it, so nobody posts against an order around its checks
 * (ADR-0039 D1).
 */
export const PRODUCTION_ORDER_DOCUMENT_TYPE = 'production_order';

/** The text of a refusal at a document the caller may not name or act for. */
export const DOCUMENT_NOT_ALLOWED = 'source_document_not_allowed';

/**
 * The source document type of an issue against a material request. Only the commands that issue
 * against the request name it, because they also use its holds; an issue that only named the
 * request would leave its issued quantities behind the ledger.
 */
export const MATERIAL_REQUEST_DOCUMENT_TYPE = 'material_request';

/** The source document of an issue against this material request. */
export function materialRequestDocument(request: { readonly id: string; readonly number: string }) {
  return { type: MATERIAL_REQUEST_DOCUMENT_TYPE, id: request.id, code: request.number };
}
