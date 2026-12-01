import { z } from 'zod';

/** Inventory design §6.8: places where stock physically sits. */
export const physicalLocationTypes = [
  'storage',
  'receiving',
  'staging',
  'production',
  'quality',
  'subcontractor',
  'in_transit',
] as const;

/** Inventory design §6.8: the sources and sinks that balance a movement, holding no stock of their own. */
export const virtualLocationTypes = [
  'supplier',
  'customer',
  'consumption',
  'production_output',
  'adjustment',
  'scrap',
  'opening',
] as const;

export const locationTypes = [...physicalLocationTypes, ...virtualLocationTypes] as const;

export const locationTypeSchema = z.enum(locationTypes);

export type LocationType = z.infer<typeof locationTypeSchema>;

export type VirtualLocationType = (typeof virtualLocationTypes)[number];
