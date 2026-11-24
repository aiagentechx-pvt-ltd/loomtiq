/**
 * INDIA COUNTRY PACK DATA (technical plan D32, rule 8). This is the only file in the module that
 * names a country's levels or places. Module logic reads the levels from `place_level` and never
 * names one.
 *
 * The places are a SAMPLE, enough to exercise the state, district, taluk and pincode cascade. They
 * are not an authoritative address list. The full dataset (all states, districts, taluks and
 * pincodes) is loaded later by the country pack task through the same `CountryPack`
 * shape, from the India Post and census files, not typed in here.
 */
import type { CountryPack } from './index';

export const indiaPack: CountryPack = {
  countryCode: 'IN',
  countryName: 'India',
  levels: [
    { key: 'country', depth: 0, name: 'Country', placeType: null },
    { key: 'state', depth: 1, name: 'State', placeType: 'S' },
    { key: 'district', depth: 2, name: 'District', placeType: 'D' },
    { key: 'taluk', depth: 3, name: 'Taluk', placeType: 'T' },
    { key: 'pincode', depth: 4, name: 'Pincode', placeType: 'Z' },
  ],
  places: [
    {
      code: 'MH',
      name: 'Maharashtra',
      children: [
        {
          code: 'PUN',
          name: 'Pune',
          children: [
            {
              code: 'KHED',
              name: 'Khed',
              children: [
                { code: '410501', name: '410501' },
                { code: '410505', name: '410505' },
              ],
            },
            { code: 'HVL', name: 'Haveli', children: [{ code: '411001', name: '411001' }] },
            { code: 'BRM', name: 'Baramati', children: [{ code: '413102', name: '413102' }] },
          ],
        },
        {
          code: 'NSK',
          name: 'Nashik',
          children: [
            { code: 'NSKT', name: 'Nashik', children: [{ code: '422001', name: '422001' }] },
          ],
        },
      ],
    },
    {
      code: 'TN',
      name: 'Tamil Nadu',
      children: [
        {
          code: 'NMK',
          name: 'Namakkal',
          children: [
            { code: 'NMKT', name: 'Namakkal', children: [{ code: '637001', name: '637001' }] },
          ],
        },
      ],
    },
    {
      code: 'TS',
      name: 'Telangana',
      children: [
        {
          code: 'HYD',
          name: 'Hyderabad',
          children: [
            { code: 'HYDT', name: 'Hyderabad', children: [{ code: '500001', name: '500001' }] },
          ],
        },
      ],
    },
  ],
};
