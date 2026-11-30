import { describe, expect, it } from 'vitest';

import type {
  MetadataSyncProjectGroup,
  MetadataSyncTableResult,
} from '@/shared/api/modules/metadataSync';

import { emptyReason, grainOf, outcomeOf } from '../scope';

const table = (keys: string[]): MetadataSyncTableResult => ({
  database: 'stg_sales',
  table: 'orders',
  adoptions: [],
  conflicts: [],
  sides: [
    {
      side: 'glue',
      kind: 'glue',
      label: 'stg_sales.orders',
      outcome: 'would-write',
      writes: keys.map((key) => ({ key, field: 'description', value: 'x' })),
    },
    {
      side: 'smus:a',
      kind: 'smus',
      label: 'orders',
      outcome: 'would-write',
      writes: keys.map((key) => ({ key, field: 'description', value: 'x' })),
    },
  ],
});

const project = (over: Partial<MetadataSyncProjectGroup>): MetadataSyncProjectGroup => ({
  projectId: 'p',
  name: 'Pipelines',
  picked: true,
  assets: 3,
  tables: 3,
  views: 0,
  databases: [],
  ...over,
});

describe('grainOf', () => {
  it("tells the table's own text from its columns, counting a field written twice once", () => {
    expect(grainOf(table(['#table', 'order_id', 'placed_at']))).toBe(
      'table description + 2 columns'
    );
    expect(grainOf(table(['order_id']))).toBe('1 column');
    expect(grainOf(table(['#table']))).toBe('table description');
  });
});

describe('outcomeOf', () => {
  it('says the worst thing first', () => {
    expect(outcomeOf({ tables: 4, writes: 2, conflicts: 1, failed: 0 }, true).label).toBe(
      '1 conflict'
    );
    expect(outcomeOf({ tables: 4, writes: 2, conflicts: 0, failed: 0 }, true).label).toBe(
      '2 fields to write'
    );
    expect(outcomeOf({ tables: 4, writes: 0, conflicts: 0, failed: 0 }, false).label).toBe(
      'In step'
    );
  });
});

describe('emptyReason', () => {
  it('flags a picked project that brought no tables, and only that', () => {
    expect(emptyReason(project({ assets: 0 }))).toMatch(/contributor seat/);
    expect(emptyReason(project({ assets: 0, picked: false }))).toBeNull();
    expect(emptyReason(project({}))).toBeNull();
  });
});
