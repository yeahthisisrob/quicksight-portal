/**
 * One table's text set side by side: a line per field, a cell per place,
 * each cell saying whether that place shows what the portal keeps, shows
 * something else, or shows nothing. A field every place agrees on is in
 * step; the rest are what a steward looks at.
 */
import type {
  MetadataSyncTableDetail,
  MetadataSyncTableField,
} from '@/shared/api/modules/metadataSync';

type Detail = MetadataSyncTableDetail;
export type CellState = MetadataSyncTableField['state']['description'][string] | 'unread';

export interface CompareCell {
  side: string;
  state: CellState;
  text?: string;
}

export interface CompareLine {
  id: string;
  key: string;
  field: 'description' | 'businessName';
  kept?: MetadataSyncTableField['description'];
  /** Two places disagree and nothing is written until a person picks. */
  disputed: boolean;
  /** Every place that has somewhere for it shows the kept text. */
  agrees: boolean;
  cells: CompareCell[];
}

export function compareLines(detail: Detail): CompareLine[] {
  const lines: CompareLine[] = [];
  for (const entry of detail.fields) {
    for (const field of ['description', 'businessName'] as const) {
      const kept = entry[field];
      const cells = detail.places.map((place): CompareCell => {
        const text = entry.shown[field][place.side];
        const state: CellState = place.read
          ? (entry.state[field][place.side] ?? 'empty')
          : 'unread';
        return { side: place.side, state, ...(text ? { text } : {}) };
      });
      const said = kept !== undefined || cells.some((c) => c.text);
      // A business name nobody gave is not a gap; an undescribed column is.
      if (!said && field === 'businessName') continue;
      lines.push({
        id: `${entry.key}:${field}`,
        key: entry.key,
        field,
        ...(kept ? { kept } : {}),
        disputed: detail.result.conflicts.some((c) => c.key === entry.key && c.field === field),
        agrees: said && cells.every((c) => c.state === 'same' || c.state === 'none'),
        cells,
      });
    }
  }
  return lines;
}

export const CELL_LABEL: Record<CellState, string> = {
  same: 'Same',
  differs: 'Different',
  empty: 'Nothing here',
  none: 'No place for it',
  unread: 'Not read',
};

/** How many lines do not agree, by what is wrong, for the line above the table. */
export function compareSummary(lines: readonly CompareLine[]) {
  const off = lines.filter((l) => !l.agrees);
  const has = (line: CompareLine, state: CellState) => line.cells.some((c) => c.state === state);
  return {
    lines: lines.length,
    agree: lines.length - off.length,
    different: off.filter((l) => has(l, 'differs')).length,
    missing: off.filter((l) => !has(l, 'differs') && has(l, 'empty') && l.cells.some((c) => c.text))
      .length,
    undescribed: off.filter((l) => !l.cells.some((c) => c.text) && !l.kept).length,
  };
}
