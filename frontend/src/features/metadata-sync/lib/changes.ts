/**
 * Every change a pass found, one row each, for the changes grid: a conflict
 * waiting for a person, an edit adopted from one place, a field written (or
 * to write) into one place, a place that failed. A pass over thousands of
 * tables has thousands of these; they are filtered, not listed.
 */
import type {
  MetadataSyncConflict,
  MetadataSyncReport,
  MetadataSyncTableResult,
} from '@/shared/api/modules/metadataSync';

import { TABLE_KEY } from './scope';

export type ChangeKind = 'conflict' | 'adopted' | 'write' | 'failed';

export interface ChangeRow {
  id: string;
  kind: ChangeKind;
  table: MetadataSyncTableResult;
  /** database.table */
  name: string;
  /** The column, or the table itself. */
  key: string;
  field?: 'description' | 'businessName';
  /** Glue, SMUS, or an asset's label. */
  place: string;
  value: string;
  was?: string;
  conflict?: MetadataSyncConflict;
}

export const placeName = (side: string) => (side === 'glue' ? 'Glue' : 'SMUS');

/** What a field is called on screen: a column, or the table's own text. */
export const fieldLabel = (key: string, field?: string) =>
  `${key === TABLE_KEY ? 'table' : key}${field === 'businessName' ? ' business name' : field ? ' description' : ''}`;

export function changeRows(report: MetadataSyncReport): ChangeRow[] {
  const rows: ChangeRow[] = [];
  for (const table of report.tables) {
    const name = `${table.database}.${table.table}`;
    for (const conflict of table.conflicts) {
      rows.push({
        id: `c:${name}:${conflict.key}:${conflict.field}`,
        kind: 'conflict',
        table,
        name,
        key: conflict.key,
        field: conflict.field,
        place: Object.keys(conflict.sides).map(placeName).join(' vs '),
        value: Object.values(conflict.sides).join(' | '),
        conflict,
      });
    }
    for (const adoption of table.adoptions) {
      rows.push({
        id: `a:${name}:${adoption.key}:${adoption.field}`,
        kind: 'adopted',
        table,
        name,
        key: adoption.key,
        field: adoption.field,
        place: `from ${placeName(adoption.from)}${adoption.lost ? ', by the rule' : ''}`,
        value: adoption.value,
        ...(adoption.lost
          ? { was: Object.values(adoption.lost).join(' | ') }
          : adoption.replaced
            ? { was: adoption.replaced }
            : {}),
      });
    }
    for (const side of table.sides) {
      if (side.outcome === 'failed') {
        rows.push({
          id: `f:${name}:${side.side}`,
          kind: 'failed',
          table,
          name,
          key: TABLE_KEY,
          place: side.kind === 'glue' ? 'Glue' : side.label,
          value: side.error ?? 'Failed',
        });
      }
      for (const write of side.writes) {
        rows.push({
          id: `w:${name}:${side.side}:${write.key}:${write.field}`,
          kind: 'write',
          table,
          name,
          key: write.key,
          field: write.field,
          place: side.kind === 'glue' ? 'Glue' : side.label,
          value: write.value,
          ...(write.was ? { was: write.was } : {}),
        });
      }
    }
  }
  return rows;
}

/** `needle` comes trimmed and lower-cased: matches the table, the field, the place or the text. */
export function changeMatches(row: ChangeRow, needle: string): boolean {
  return [row.name, row.key, row.place, row.value].some((v) => v.toLowerCase().includes(needle));
}
