import type { EntryDecimals, StockLifeFacts } from '../../application/ports';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { LifeSpan, StockLine } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { asUser, type SeededTenant, type SeededUser } from '@loomtiq/testing';
import type { VerifiedAuthContext } from '@loomtiq/tenancy';
import type { WriteCaller } from '@loomtiq/write';
import { permissions, type HandlingUnitFacts, type ShippingPorts } from '../../index';
import { branchOf, database, home, insertDispatch, insertLine } from './dispatch-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
export const ALL_KEYS = permissions.map(permissionKey);

export const HOST_BUSINESS_DATE = '2026-12-22';

function companyOf(tenant: SeededTenant): string {
  const company = tenant.companies[0];
  if (!company) {
    throw new Error('the fixture needs a company');
  }
  return company.id;
}

export async function callerWith(
  user: SeededUser,
  granted: readonly string[] = ALL_KEYS,
  db: AppDatabase = database.app,
): Promise<WriteCaller> {
  const auth: VerifiedAuthContext = {
    tenantId: user.tenantId,
    userId: user.id,
    assignment: user.assignment,
  };
  return {
    db,
    catalogue,
    resolver: database.resolver,
    auth,
    granted: new Set(granted),
    scope: await database.resolver.resolve(auth),
    actor: { type: 'user', id: user.id, label: user.email },
  };
}

/** The series the seed would create. Leave one out to test a missing series. */
export async function createSeries(
  documentTypes: readonly string[] = ['dispatch', 'gate_pass'],
): Promise<void> {
  const at = home();
  await asUser(database, at.users.corporate, async (tx) => {
    for (const documentType of documentTypes) {
      const prefix = documentType === 'dispatch' ? 'DSP' : 'GP';
      await saveSeries(tx, {
        tenantId: at.id,
        actorId: at.users.corporate.id,
        companyId: companyOf(at),
        documentType,
        template: `${prefix}-{seq:5}`,
      });
    }
  });
}

interface KeyOptions {
  readonly code?: string;
  readonly onHand?: string;
  readonly reserved?: string;
  readonly unit?: string;
  readonly status?: StockLine['status'];
  readonly placeType?: string;
  readonly branchId?: string;
  readonly lotCode?: string;
  readonly expiryDate?: string;
  /** The item's own least life at dispatch. */
  readonly minimumLife?: LifeSpan;
}

/** The owner of stock, as shipping sees it: unknown ids are absent, not errors. */
export class FakeStock {
  stockCalls = 0;
  unitCalls = 0;
  decimalCalls = 0;
  minimumLifeCalls = 0;
  /** The entry decimals by unit code; a code not set here is answered as not listed. */
  readonly entryDecimals = new Map<string, EntryDecimals>();
  /** The tenant's least life at dispatch. */
  tenantMinimumLife: LifeSpan | null = null;
  readonly place = { id: uuidv7(), code: 'FG-01', type: 'storage' };
  private readonly keys = new Map<string, StockLine & { branchId: string }>();
  private readonly lives = new Map<string, StockLifeFacts>();
  private readonly units = new Map<string, HandlingUnitFacts>();

  addKey(options: KeyOptions = {}): string {
    const id = uuidv7();
    const unit = options.unit ?? 'H87';
    this.lives.set(id, {
      lotCode: options.lotCode ?? null,
      expiryDate: options.expiryDate ?? null,
      dispatchMinimumLife: options.minimumLife ?? null,
    });
    this.keys.set(id, {
      branchId: options.branchId ?? branchOf(home()),
      stockKeyId: id,
      item: { id: uuidv7(), code: options.code ?? 'item_a', name: 'Item A' },
      variant: null,
      location: {
        id: this.place.id,
        code: this.place.code,
        type: options.placeType ?? this.place.type,
        path: this.place.code,
      },
      status: options.status ?? 'available',
      statusReason: null,
      stateKey: 'available',
      segment: null,
      onHand: { value: options.onHand ?? '120', unit },
      reserved: { value: options.reserved ?? '0', unit },
      availableToPromise: null,
      lot:
        options.lotCode === undefined
          ? null
          : { id: uuidv7(), code: options.lotCode, attributes: [] },
      handlingUnit: null,
      lastMovementAt: '2026-12-22T00:00:00.000Z',
    });
    return id;
  }

  /** A unit that holds the given keys; the keys' holder is the unit itself unless they sit deeper. */
  addUnit(
    stockKeyIds: readonly string[],
    options: { parentId?: string | null; branchId?: string; code?: string } = {},
  ): string {
    const id = uuidv7();
    const code = options.code ?? `U-${this.units.size + 1}`;
    for (const stockKeyId of stockKeyIds) {
      const key = this.keys.get(stockKeyId);
      if (key && !key.handlingUnit) {
        key.handlingUnit = { id, code, typeKey: 'unit_type_a', attributes: [] };
      }
    }
    const contents = stockKeyIds.flatMap((stockKeyId) => {
      const key = this.keys.get(stockKeyId);
      return key
        ? [
            {
              stockKeyId,
              status: key.status,
              onHand: key.onHand.value,
              reserved: key.reserved?.value ?? '0',
            },
          ]
        : [];
    });
    this.units.set(id, {
      id,
      code,
      typeKey: 'unit_type_a',
      branchId: options.branchId ?? branchOf(home()),
      parentId: options.parentId ?? null,
      place: contents.length > 0 ? { id: this.place.id, code: this.place.code } : null,
      contents,
    });
    return id;
  }

  /** The stock keys in the given units, each with the unit it is shipped with. */
  contentKeysOf(unitIds: readonly string[]): { handlingUnitId: string; fromStockKeyId: string }[] {
    return unitIds.flatMap((handlingUnitId) =>
      (this.units.get(handlingUnitId)?.contents ?? []).map((content) => ({
        handlingUnitId,
        fromStockKeyId: content.stockKeyId,
      })),
    );
  }

  ports(): ShippingPorts {
    const company = companyOf(home());
    return {
      companyOfBranch: () => Promise.resolve(company),
      describeStockLines: (_tx, ids) => {
        this.stockCalls += 1;
        return Promise.resolve(ids.flatMap((id) => this.keys.get(id) ?? []));
      },
      describeHandlingUnits: (_tx, ids) => {
        this.unitCalls += 1;
        return Promise.resolve(new Map(ids.flatMap((id) => this.entryOf(id))));
      },
      describeStockLife: (_tx, ids) =>
        Promise.resolve(new Map([...this.lives].filter(([id]) => ids.includes(id)))),
      dispatchMinimumLife: () => {
        this.minimumLifeCalls += 1;
        return Promise.resolve(this.tenantMinimumLife);
      },
      entryDecimals: (_tx, { unitCodes }) => {
        this.decimalCalls += 1;
        return Promise.resolve(
          new Map(
            unitCodes.map((code) => [code, this.entryDecimals.get(code) ?? { kind: 'not_listed' }]),
          ),
        );
      },
      lockStockToShip: () => Promise.reject(new Error('create dispatch does not lock stock')),
      shipStock: () => Promise.reject(new Error('create dispatch does not ship stock')),
      shipUnits: () => Promise.reject(new Error('create dispatch does not ship units')),
    };
  }

  private entryOf(id: string): [string, HandlingUnitFacts][] {
    const unit = this.units.get(id);
    return unit ? [[id, unit]] : [];
  }
}

/** A dispatch that already went through the gate: it must not count against free stock. */
export async function storeShippedLine(stockKeyId: string, quantityValue: string): Promise<void> {
  const at = home();
  await asUser(database, at.users.corporate, async (tx) => {
    const dispatchId = await insertDispatch(tx, at, {
      // Out of the way of the numbers the series gives in a test.
      number: 'DSP-90001',
      passNumber: 'GP-90001',
      status: 'shipped',
      shippedAt: new Date(),
      shippedById: at.users.corporate.id,
      shippedByName: 'Guard A',
      shipMovementId: uuidv7(),
    });
    await insertLine(tx, at, { dispatchId, stockKeyId, quantityValue });
  });
}
