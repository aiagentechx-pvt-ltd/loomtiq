import type { PackingListTemplateQuery } from '@loomtiq/contracts';
import {
  memoryCommitOrderImport,
  memoryCommitPackingList,
  memoryOrderImportTemplate,
  memoryPackingListTemplate,
  memoryPreviewOrderImport,
  memoryPreviewPackingList,
  type OrderImportCommits,
  type PackingListCommits,
} from './memory-packing-list';
import type {
  OrderImportCommitOutcome,
  OrderImportFileRequest,
  OrderImportPreviewOutcome,
  OrderImportTemplateOutcome,
  PackingListCommitOutcome,
  PackingListCommitRequest,
  PackingListPreviewOutcome,
  PackingListPreviewRequest,
  PackingListTemplateOutcome,
} from './purchasing-read-api';

export interface MemoryImportCommitState {
  packingListCommits: PackingListCommits;
  orderImportCommits: OrderImportCommits;
}

/** Packing-list and order-import sample writes shared by the memory purchasing API. */
export class MemoryPurchasingImports {
  private importCommits: MemoryImportCommitState = {
    packingListCommits: new Map(),
    orderImportCommits: new Map(),
  };

  protected bindImportCommits(commits: MemoryImportCommitState): void {
    this.importCommits = commits;
  }

  packingListTemplate(_query: PackingListTemplateQuery): Promise<PackingListTemplateOutcome> {
    return Promise.resolve(memoryPackingListTemplate());
  }

  previewPackingList(request: PackingListPreviewRequest): Promise<PackingListPreviewOutcome> {
    return Promise.resolve(memoryPreviewPackingList(request));
  }

  commitPackingList(request: PackingListCommitRequest): Promise<PackingListCommitOutcome> {
    return Promise.resolve(memoryCommitPackingList(this.importCommits.packingListCommits, request));
  }

  orderImportTemplate(): Promise<OrderImportTemplateOutcome> {
    return Promise.resolve(memoryOrderImportTemplate());
  }

  previewOrderImport(request: OrderImportFileRequest): Promise<OrderImportPreviewOutcome> {
    return Promise.resolve(memoryPreviewOrderImport(request));
  }

  commitOrderImport(request: OrderImportFileRequest): Promise<OrderImportCommitOutcome> {
    return Promise.resolve(memoryCommitOrderImport(this.importCommits.orderImportCommits, request));
  }
}
