import { describe, expect, it } from 'vitest';

import { GLUE_SIDE, type Shown, smusSide, type TableRecord } from '../../types';
import { columnStates, placeState } from '../columnStates';

const SMUS = smusSide('a');
const VIEW = smusSide('v');
const kept = (value: string) => ({ value, from: 'smus' as const, at: '2026-01-01T00:00:00.000Z' });

const record: TableRecord = {
  version: 1,
  database: 'sales',
  table: 'orders',
  text: {
    agreed: { description: kept('Agreed.') },
    changed: { description: kept('Kept.') },
    absent: { description: kept('Only SMUS.') },
    disputed: { description: kept('Old.') },
  },
  left: {},
  history: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const shown: Record<string, Shown> = {
  [GLUE_SIDE]: {
    agreed: { description: 'Agreed.' },
    changed: { description: 'Glue says otherwise.' },
    absent: {},
    disputed: { description: 'Glue.' },
    bare: {},
  },
  [SMUS]: {
    agreed: { description: 'Agreed.' },
    changed: { description: 'Kept.' },
    absent: { description: 'Only SMUS.' },
    disputed: { description: 'SMUS.' },
  },
  [VIEW]: { agreed: { description: 'Agreed.' } },
};

const read = {
  record,
  shown,
  // The view has only one of the columns; the others are not its to show.
  limits: { [VIEW]: ['agreed'] } as Record<string, string[]>,
  result: {
    conflicts: [
      {
        key: 'disputed',
        field: 'description' as const,
        sides: { [GLUE_SIDE]: 'Glue.', [SMUS]: 'SMUS.' },
      },
    ],
  },
};

describe('placeState', () => {
  it('says how a place stands against the kept text, and none where it has no room', () => {
    expect(placeState(read, GLUE_SIDE, 'agreed', 'description')).toBe('same');
    expect(placeState(read, GLUE_SIDE, 'changed', 'description')).toBe('differs');
    expect(placeState(read, GLUE_SIDE, 'absent', 'description')).toBe('empty');
    expect(placeState(read, VIEW, 'changed', 'description')).toBe('none');
    expect(placeState(read, GLUE_SIDE, 'agreed', 'businessName')).toBe('empty');
  });
});

describe('columnStates', () => {
  it('gives each column the most pressing thing true of its description', () => {
    expect(columnStates(read)).toEqual({
      absent: 'missing',
      agreed: 'step',
      bare: 'none',
      changed: 'differs',
      disputed: 'conflict',
    });
  });
});
