/**
 * How a field stands in each place against what the portal keeps, told the
 * way the sync tells it (Glue's cut of a long text is the same text), and
 * each column's description in one word across all of them.
 */
import type {
  ColumnState,
  PlaceState,
  Shown,
  SideId,
  SyncField,
  TableRecord,
  TableResult,
} from '../types';
import { TABLE_KEY } from '../types';
import { shownAs } from './merge';

interface Read {
  record: TableRecord;
  /** What each place read showed. */
  shown: Record<SideId, Shown>;
  /** For a view's asset, the only columns it has. */
  limits: Record<SideId, string[]>;
}

export function placeState(read: Read, side: SideId, key: string, field: SyncField): PlaceState {
  const limit = read.limits[side];
  if (limit && key !== TABLE_KEY && !limit.includes(key)) return 'none';
  const text = read.shown[side]?.[key]?.[field]?.trim();
  const kept = read.record.text[key]?.[field]?.value;
  if (kept === undefined) return text ? 'differs' : 'empty';
  const wanted = shownAs(side, key, field, kept);
  if (wanted === undefined) return 'none';
  return text === wanted ? 'same' : text ? 'differs' : 'empty';
}

/**
 * Every column's description in a word: waiting for a person, said
 * differently somewhere, missing somewhere, the same everywhere, or said
 * nowhere. The most pressing one true of it.
 */
export function columnStates(
  read: Read & { result: Pick<TableResult, 'conflicts'> }
): Record<string, ColumnState> {
  const keys = new Set<string>(Object.keys(read.record.text));
  for (const side of Object.values(read.shown)) for (const key of Object.keys(side)) keys.add(key);
  keys.delete(TABLE_KEY);
  const disputed = new Set(
    read.result.conflicts.filter((c) => c.field === 'description').map((c) => c.key)
  );
  const out: Record<string, ColumnState> = {};
  for (const key of [...keys].sort()) {
    const places = Object.keys(read.shown)
      .map((side) => placeState(read, side, key, 'description'))
      .filter((state) => state !== 'none');
    const said =
      read.record.text[key]?.description?.value !== undefined ||
      Object.values(read.shown).some((side) => Boolean(side[key]?.description?.trim()));
    if (disputed.has(key)) out[key] = 'conflict';
    else if (!said) out[key] = 'none';
    else if (places.includes('differs')) out[key] = 'differs';
    else if (places.includes('empty')) out[key] = 'missing';
    else out[key] = 'step';
  }
  return out;
}
