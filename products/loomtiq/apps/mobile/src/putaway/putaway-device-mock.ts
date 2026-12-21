/** Stands in for `@loomtiq/mobile-kit/device` in the put-away specs: no camera, and command ids that count up. */
let idCount = 0;

export const BarcodeCamera = () => null;

export function newUuidV7(): string {
  idCount += 1;
  return `0190a3c4-0000-7000-8000-${String(idCount).padStart(12, '0')}`;
}

export function resetCommandIds(): void {
  idCount = 0;
}
