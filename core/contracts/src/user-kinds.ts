/** Our staff, or a person at a supplier who acts only for that supplier (ADR-0031 D1). */
export const userKinds = ['staff', 'supplier'] as const;
export type UserKind = (typeof userKinds)[number];
