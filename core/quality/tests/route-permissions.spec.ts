import 'reflect-metadata';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { MeasuresController } from '../api/measures.controller';
import { QualityController } from '../api/quality.controller';
import { permissions } from '../domain/permissions';

function permissionOf(method: string): unknown {
  return Reflect.getMetadata(REQUIRED_PERMISSION, Reflect.get(QualityController.prototype, method));
}

describe('quality routes check their own action', () => {
  it.each([
    ['worklist', 'quality.request.view'],
    ['assignees', 'quality.request.edit'],
    ['worklistSummary', 'quality.request.view'],
    ['request', 'quality.request.view'],
    ['findings', 'quality.request.view'],
    ['decide', 'quality.disposition.save'],
    ['recordReceiptResult', 'quality.disposition.save'],
    ['rejectReceipt', 'quality.disposition.save'],
    ['assign', 'quality.request.edit'],
    ['moveToInspection', 'quality.inspection-move.save'],
  ])('QA-T03 TC9 %s requires %s', (method, key) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it.each([
    ['inspectionSetup', 'quality.inspection.view'],
    ['startInspection', 'quality.inspection.save'],
  ])('FPI-09 TC6 %s requires %s', (method, key) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it.each([
    ['recordResult', 'quality.inspection.save'],
    ['recordDefect', 'quality.inspection.save'],
    ['voidResultLine', 'quality.inspection.save'],
  ])('#947 TC8 %s requires %s', (method, key) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it.each([
    ['finishUnit', 'quality.inspection.save'],
    ['finishInspection', 'quality.inspection.save'],
  ])('#949 TC9 %s requires %s', (method, key) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it('#950 TC8 inspectionRun requires quality.inspection.view', () => {
    expect(permissionOf('inspectionRun')).toBe('quality.inspection.view');
  });

  it('#1824 TC4 needs the permission', () => {
    expect(permissionOf('unitLastResults')).toBe('quality.inspection.view');
  });

  it('#2065 TC5 defectPhoto requires quality.inspection.view', () => {
    expect(permissionOf('defectPhoto')).toBe('quality.inspection.view');
  });

  it('#1274 TC6 the measures are read behind the request view permission', () => {
    expect(Object.getOwnPropertyNames(MeasuresController.prototype)).toEqual([
      'constructor',
      'measures',
      'qualityTrend',
      'supplierQuality',
      'businessDateOf',
    ]);
  });

  it.each(['measures', 'qualityTrend', 'supplierQuality'] as const)(
    '#1274 TC6 #1792 #1798 %s is read behind the request view permission',
    (route) => {
      expect(Reflect.getMetadata(REQUIRED_PERMISSION, MeasuresController.prototype[route])).toBe(
        'quality.request.view',
      );
    },
  );

  it('#2052 TC10 removeSampleUnit requires quality.inspection.save', () => {
    expect(permissionOf('removeSampleUnit')).toBe('quality.inspection.save');
  });

  it('#2063 TC6 the approval of a further inspection is no permission of the decision route', () => {
    expect(permissionOf('decide')).toBe('quality.disposition.save');
    expect(permissions.map(permissionKey)).toContain('quality.inspection.approve');
  });

  it('#2045 TC7 the sampling plan permissions are registered for the routes of the host', () => {
    expect(permissions.map(permissionKey)).toEqual(
      expect.arrayContaining(['quality.sampling-plan.view', 'quality.sampling-plan.edit']),
    );
  });

  it('QA-T03 TC9 every handler has a permission', () => {
    const handlers = Object.getOwnPropertyNames(QualityController.prototype).filter(
      (name) => name !== 'constructor' && name !== 'reader' && name !== 'callerOf',
    );
    expect(handlers.sort()).toEqual([
      'assign',
      'assignees',
      'decide',
      'defectPhoto',
      'findings',
      'finishInspection',
      'finishUnit',
      'inspectionRun',
      'inspectionSetup',
      'moveToInspection',
      'recordDefect',
      'recordReceiptResult',
      'recordResult',
      'rejectReceipt',
      'removeSampleUnit',
      'request',
      'startInspection',
      'unitLastResults',
      'voidResultLine',
      'worklist',
      'worklistSummary',
    ]);
  });
});
