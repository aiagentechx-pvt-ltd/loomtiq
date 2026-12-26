import { foldLineProgress, type LineProgressEvent } from '../domain';

function part(counted: string, keptOpen = '0'): LineProgressEvent {
  return { kind: 'part', counted, keptOpen };
}

function closing(quantity: string): LineProgressEvent {
  return { kind: 'closing', quantity };
}

const firstPartKeepsFourOpen = part('82', '4');

describe('line progress', () => {
  it('#2088 TC1 still expects what the first part keeps open', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen])).toEqual({
      declared: '86',
      received: '82',
      closed: '0',
      stillExpected: '4',
    });
  });

  it('#2088 TC2 expects nothing once the second part brings the rest', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen, part('4')])).toMatchObject({
      received: '86',
      closed: '0',
      stillExpected: '0',
    });
  });

  it('#2088 TC3 closes a shortage that is not kept open', () => {
    expect(foldLineProgress('86', [part('82')])).toMatchObject({ closed: '4', stillExpected: '0' });
  });

  it('#2088 TC4 never expects less than zero when more arrives than was declared', () => {
    expect(foldLineProgress('86', [part('90')])).toMatchObject({
      received: '90',
      closed: '0',
      stillExpected: '0',
    });
  });

  it('#2088 TC5 closes the rest a person says will not come', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen, closing('4')])).toMatchObject({
      received: '82',
      closed: '4',
      stillExpected: '0',
    });
  });

  it('#2088 TC6 keeps no more open than the shortage', () => {
    expect(foldLineProgress('86', [part('82', '6')])).toMatchObject({
      closed: '0',
      stillExpected: '4',
    });
  });

  it('#2088 TC7 closes no more than is still expected', () => {
    expect(foldLineProgress('86', [part('83', '3'), closing('4')])).toMatchObject({
      closed: '3',
      stillExpected: '0',
    });
  });

  it('#2088 TC8 adds decimals exactly', () => {
    expect(foldLineProgress('0.3', [part('0.1', '0.2'), part('0.2')])).toMatchObject({
      received: '0.3',
      stillExpected: '0',
    });
  });

  it('#2088 TC9 keeps open what a second part leaves', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen, part('3', '1')])).toMatchObject({
      received: '85',
      closed: '0',
      stillExpected: '1',
    });
  });

  it('#2088 TC10 closes what a second part leaves and does not keep open', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen, part('3')])).toMatchObject({
      received: '85',
      closed: '1',
      stillExpected: '0',
    });
  });

  it('#2088 TC11 expects nothing when the second part brings more than the rest', () => {
    expect(foldLineProgress('86', [firstPartKeepsFourOpen, part('6')])).toMatchObject({
      received: '88',
      closed: '0',
      stillExpected: '0',
    });
  });

  it('#2088 TC12 closes the rest a second part keeps open, the same way each time', () => {
    const events = [firstPartKeepsFourOpen, part('3', '1'), closing('1')];
    const closed = { declared: '86', received: '85', closed: '1', stillExpected: '0' };

    expect(foldLineProgress('86', events)).toEqual(closed);
    expect(foldLineProgress('86', events)).toEqual(closed);
  });
});
