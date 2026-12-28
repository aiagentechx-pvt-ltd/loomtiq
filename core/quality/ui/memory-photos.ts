import { newCommandId } from '@loomtiq/ui/form';
import type { InspectionOutcome, StoredPhoto } from './quality-inspection-api';

/** The photos of the in-memory inspections. */
export class MemoryPhotos {
  private readonly files = new Map<string, File>();

  store(file: File): InspectionOutcome<StoredPhoto> {
    const id = newCommandId();
    this.files.set(id, file);
    return { ok: true, result: { id, name: file.name } };
  }

  /** The bytes of a stored photo, or undefined for an id that was never stored. */
  read(id: string): File | undefined {
    return this.files.get(id);
  }
}
