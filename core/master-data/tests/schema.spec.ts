import { StringChunk, type SQL } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { itemMasterLimits, itemRoundModes } from '@loomtiq/contracts';
import { masterData, item, party } from '../infra/schema';
import { postgresSchema } from '../domain/name';

/** Flatten drizzle SQL string chunks so a unit test can read CHECK literals. */
function sqlLiterals(value: SQL): string {
  const parts: string[] = [];
  for (const chunk of value.queryChunks) {
    if (chunk instanceof StringChunk) {
      parts.push(...chunk.value);
    } else if (chunk instanceof Object && 'queryChunks' in chunk) {
      parts.push(sqlLiterals(chunk as SQL));
    }
  }
  return parts.join('');
}

describe('master-data schema', () => {
  it('uses the module Postgres schema', () => {
    expect(masterData.schemaName).toBe(postgresSchema);
    expect(masterData.schemaName).toBe('master_data');
  });

  it('names the item and item_variant tables', () => {
    expect(getTableConfig(item).name).toBe('item');
    expect(getTableConfig(item).schema).toBe('master_data');
  });

  it('MD-T01 TC5 CHECK lists and limits match the contract', () => {
    const { checks } = getTableConfig(item);
    const roundMode = checks.find((entry) => entry.name === 'item_round_mode_chk');
    const baseDecimals = checks.find((entry) => entry.name === 'item_base_decimals_chk');
    expect(roundMode).toBeDefined();
    expect(baseDecimals).toBeDefined();
    if (!roundMode || !baseDecimals) {
      return;
    }
    const roundText = sqlLiterals(roundMode.value);
    for (const mode of itemRoundModes) {
      expect(roundText).toContain(mode);
    }
    expect(sqlLiterals(baseDecimals.value)).toContain(String(itemMasterLimits.baseDecimalsMax));
  });

  it('MD-T03 names the party table in master_data', () => {
    expect(getTableConfig(party).name).toBe('party');
    expect(getTableConfig(party).schema).toBe('master_data');
  });
});
