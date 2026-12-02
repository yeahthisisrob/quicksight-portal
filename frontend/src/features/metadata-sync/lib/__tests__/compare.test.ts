import { describe, expect, it } from 'vitest';

import type { MetadataSyncTableDetail } from '@/shared/api/modules/metadataSync';

import { compareLines, compareSummary } from '../compare';

const SMUS = 'smus:a';
const kept = (value: string) => ({ value, from: 'smus' as const, at: '2026-01-01T00:00:00.000Z' });

const detail = (
  fields: MetadataSyncTableDetail['fields'],
  conflicts: MetadataSyncTableDetail['result']['conflicts'] = [],
  read = true
): MetadataSyncTableDetail => ({
  row: {
    database: 'sales',
    table: 'orders',
    columns: fields.length,
    described: 0,
    tableDescribed: false,
    conflicts: conflicts.length,
    pending: 0,
    failed: 0,
    places: 2,
  },
  result: { database: 'sales', table: 'orders', adoptions: [], conflicts, sides: [] },
  places: [
    { side: 'glue', kind: 'glue', label: 'sales.orders', read },
    { side: SMUS, kind: 'smus', label: 'Orders', read: true },
  ],
  fields,
  history: [],
  writes: true,
});

const none = { glue: 'none' as const, [SMUS]: 'empty' as const };

describe('compareLines', () => {
  it('says a field agrees only when every place with room for it shows the kept text', () => {
    const lines = compareLines(
      detail([
        {
          key: 'order_id',
          description: kept('The order.'),
          shown: { description: { glue: 'The order.', [SMUS]: 'The order.' }, businessName: {} },
          state: { description: { glue: 'same', [SMUS]: 'same' }, businessName: none },
        },
        {
          key: 'status',
          description: kept('Where it is.'),
          shown: { description: { [SMUS]: 'Where it is.' }, businessName: {} },
          state: { description: { glue: 'empty', [SMUS]: 'same' }, businessName: none },
        },
      ])
    );
    expect(lines.map((l) => [l.key, l.agrees])).toEqual([
      ['order_id', true],
      ['status', false],
    ]);
    expect(lines[1]?.cells).toEqual([
      { side: 'glue', state: 'empty' },
      { side: SMUS, state: 'same', text: 'Where it is.' },
    ]);
  });

  it('keeps an undescribed column as a line, and leaves out a business name nobody gave', () => {
    const lines = compareLines(
      detail([
        {
          key: 'region',
          shown: { description: {}, businessName: {} },
          state: { description: { glue: 'empty', [SMUS]: 'empty' }, businessName: none },
        },
      ])
    );
    expect(lines.map((l) => l.id)).toEqual(['region:description']);
    expect(lines[0]?.agrees).toBe(false);
  });

  it('marks a field in conflict, and a place that was not read', () => {
    const [line] = compareLines(
      detail(
        [
          {
            key: 'placed_at',
            shown: { description: { glue: 'UTC.', [SMUS]: 'Local.' }, businessName: {} },
            state: { description: { glue: 'differs', [SMUS]: 'differs' }, businessName: none },
          },
        ],
        [{ key: 'placed_at', field: 'description', sides: { glue: 'UTC.', [SMUS]: 'Local.' } }],
        false
      )
    );
    expect(line).toMatchObject({ disputed: true, agrees: false });
    expect(line?.cells[0]?.state).toBe('unread');
  });
});

describe('compareSummary', () => {
  it('counts what agrees, what differs, what one place lacks and what nobody described', () => {
    const lines = compareLines(
      detail([
        {
          key: 'a',
          description: kept('A.'),
          shown: { description: { glue: 'A.', [SMUS]: 'A.' }, businessName: {} },
          state: { description: { glue: 'same', [SMUS]: 'same' }, businessName: none },
        },
        {
          key: 'b',
          description: kept('B.'),
          shown: { description: { glue: 'Old B.', [SMUS]: 'B.' }, businessName: {} },
          state: { description: { glue: 'differs', [SMUS]: 'same' }, businessName: none },
        },
        {
          key: 'c',
          description: kept('C.'),
          shown: { description: { [SMUS]: 'C.' }, businessName: {} },
          state: { description: { glue: 'empty', [SMUS]: 'same' }, businessName: none },
        },
        {
          key: 'd',
          shown: { description: {}, businessName: {} },
          state: { description: { glue: 'empty', [SMUS]: 'empty' }, businessName: none },
        },
      ])
    );
    expect(compareSummary(lines)).toEqual({
      lines: 4,
      agree: 1,
      different: 1,
      missing: 1,
      undescribed: 1,
    });
  });
});
