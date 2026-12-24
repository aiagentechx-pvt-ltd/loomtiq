import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { dispatchErrors, documentNumberErrors } from '@loomtiq/contracts';
import { WriteError, WriteErrorCode } from '@loomtiq/write';
import { ShippingController } from '../api/shipping.controller';
import { httpWriteFailure, WriteErrorFilter } from '../api/write-error.filter';
import { refuseWith, type DispatchError } from '../application/refusal';

const controllers = [ShippingController];

function refusalOf(error: DispatchError): WriteError {
  try {
    return refuseWith(error, 'dispatchId', 'DSP-00001');
  } catch (caught) {
    if (caught instanceof WriteError) {
      return caught;
    }
    throw caught;
  }
}

describe('shipping controllers answer their own refusals', () => {
  it('FGD-T09 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('FGD-T09 TC1 $name binds the shipping WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });

  it.each([...Object.values(dispatchErrors), documentNumberErrors.numberTaken])(
    'FGD-T09 TC3 sends the refusal $code as 422 with its own code',
    (error) => {
      const mapped = httpWriteFailure(refusalOf(error));
      expect(mapped.status).toBe(422);
      expect(mapped.body).toMatchObject({ code: error.code, message: error.message });
    },
  );

  it('FGD-T09 TC3 keeps the status of a write error that is not a shipping refusal', () => {
    const conflict = new WriteError(WriteErrorCode.conflict, 'Sent again with another body.');
    expect(httpWriteFailure(conflict).status).toBe(conflict.status);
  });
});
