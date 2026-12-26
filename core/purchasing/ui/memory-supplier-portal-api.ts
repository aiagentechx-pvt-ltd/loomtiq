import { gateCommandErrors, gatePassErrors, type SupplierPortalHome } from '@loomtiq/contracts';
import { writeRefusal } from '@loomtiq/write/envelope';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { receivingSamplePeople } from './purchasing-receiving-sample';
import type { SupplierPortalApi } from './supplier-portal-api';
import { sampleSupplierPortalHome, sampleSupplierPortalOrder } from './supplier-portal-sample';

export interface MemorySupplierPortalApiOptions {
  home?: SupplierPortalHome;
  /** The store the packing-list and gate-pass methods run on. */
  purchasing?: MemoryPurchasingApi;
}

/**
 * The portal on the memory store: the read answers the sample, and the packing-list and gate-pass
 * methods run on the purchasing store with the supplier the home names.
 */
export class MemorySupplierPortalApi implements SupplierPortalApi {
  private readonly homeData: SupplierPortalHome;
  private readonly purchasing: MemoryPurchasingApi;

  constructor(options: MemorySupplierPortalApiOptions = {}) {
    this.homeData = structuredClone(options.home ?? sampleSupplierPortalHome());
    this.purchasing =
      options.purchasing ??
      new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  }

  home = () => Promise.resolve(structuredClone(this.homeData));

  order = (purchaseOrderId: string) => {
    const sample = sampleSupplierPortalOrder();
    return Promise.resolve(sample.purchaseOrder.id === purchaseOrderId ? sample : null);
  };

  packingListTemplate = () => this.purchasing.packingListTemplate({ supplierId: this.supplierId });

  previewPackingList: SupplierPortalApi['previewPackingList'] = ({ request, file }) =>
    this.purchasing.previewPackingList({
      request: { ...request, supplierId: this.supplierId },
      file,
    });

  commitPackingList: SupplierPortalApi['commitPackingList'] = ({ request, file }) =>
    this.purchasing.commitPackingList({
      request: { ...request, supplierId: this.supplierId },
      file,
    });

  gatePassSheet = (expectedReceiptId: string) =>
    this.shipment(expectedReceiptId) === undefined
      ? Promise.resolve(null)
      : this.purchasing.gatePassSheet(expectedReceiptId);

  issueGatePass: SupplierPortalApi['issueGatePass'] = async (command) => {
    const shipment = this.shipment(command.expectedReceiptId);
    if (shipment === undefined) {
      return writeRefusal(gateCommandErrors.expectedReceiptNotFound);
    }
    if (shipment.expectedReceipt.status !== 'submitted') {
      return writeRefusal(gatePassErrors.expectedReceiptNotSubmitted);
    }
    if (shipment.gatePass !== null) {
      return writeRefusal(gatePassErrors.gatePassAlreadyIssued);
    }
    const issued = await this.purchasing.issueGatePass(command);
    if (issued.ok) {
      const { gatePassId, number } = issued.result;
      shipment.gatePass = { gatePassId, number, issuedAt: new Date().toISOString() };
    }
    return issued;
  };

  private shipment(expectedReceiptId: string) {
    return this.homeData.shipments.find((entry) => entry.expectedReceipt.id === expectedReceiptId);
  }

  private get supplierId(): string {
    return this.homeData.supplier.id;
  }
}
