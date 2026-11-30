import { describe, expect, it } from 'vitest';

import type { MetadataSyncReport } from '@/shared/api/modules/metadataSync';

import { changeMatches, changeRows, fieldLabel } from '../changes';

const report = {
  tables: [
    {
      database: 'stg_sales',
      table: 'orders',
      adoptions: [{ key: 'order_id', field: 'description', value: 'The order.', from: 'glue' }],
      conflicts: [
        {
          key: 'placed_at',
          field: 'description',
          sides: { glue: 'In UTC.', 'smus:a': 'Store time.' },
        },
      ],
      sides: [
        {
          side: 'smus:a',
          kind: 'smus',
          label: 'Orders',
          outcome: 'would-write',
          writes: [{ key: '#table', field: 'description', value: 'One row per order.' }],
        },
        {
          side: 'glue',
          kind: 'glue',
          label: 'stg_sales.orders',
          outcome: 'failed',
          writes: [],
          error: 'AccessDenied',
        },
      ],
    },
  ],
} as unknown as MetadataSyncReport;

describe('changeRows', () => {
  it('makes one row per conflict, adoption, failed place and field written', () => {
    expect(changeRows(report).map((r) => [r.kind, r.key, r.place])).toEqual([
      ['conflict', 'placed_at', 'Glue vs SMUS'],
      ['adopted', 'order_id', 'from Glue'],
      ['write', '#table', 'Orders'],
      ['failed', '#table', 'Glue'],
    ]);
  });

  it('gives every row its own id', () => {
    const ids = changeRows(report).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('changeMatches', () => {
  it('finds a row by its table, column, place or text', () => {
    const [conflict] = changeRows(report);
    if (!conflict) throw new Error('fixture');
    expect(changeMatches(conflict, 'stg_sales.')).toBe(true);
    expect(changeMatches(conflict, 'placed')).toBe(true);
    expect(changeMatches(conflict, 'store time')).toBe(true);
    expect(changeMatches(conflict, 'returns')).toBe(false);
  });
});

describe('fieldLabel', () => {
  it("names the table's own text apart from a column's", () => {
    expect(fieldLabel('#table', 'description')).toBe('table description');
    expect(fieldLabel('order_id', 'businessName')).toBe('order_id business name');
  });
});
