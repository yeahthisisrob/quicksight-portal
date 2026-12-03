/**
 * The columns list as rows: each column one kind, by how it ties back to
 * SageMaker Unified Studio, with the numbers a person sorts by. No React,
 * no network; unit-tested.
 */
import type { ColumnCatalogItem } from '@/shared/api/modules/data-catalog';

/**
 * Tied to a column the SMUS table names; on a dataset tied to a SMUS table
 * that does not name it; or on datasets no SMUS table matched.
 */
export type ColumnKind = 'matched' | 'unnamed' | 'outside';

export interface ColumnRow extends ColumnCatalogItem {
  id: string;
  kind: ColumnKind;
  /** The SMUS table it comes from, when one matched. */
  table: string;
  description: string;
  type: string;
  datasetCount: number;
  calculatedCount: number;
  dashboards: number;
  analyses: number;
  visuals: number;
}

export function kindOfColumn(item: ColumnCatalogItem): ColumnKind {
  if (!item.smus) return 'outside';
  return item.smus.columnName ? 'matched' : 'unnamed';
}

export function columnRows(items: readonly ColumnCatalogItem[]): ColumnRow[] {
  return items.map((item) => ({
    ...item,
    id: item.name,
    kind: kindOfColumn(item),
    table: item.smus?.name ?? '',
    description: item.smus?.description ?? '',
    type: item.dataType?.toLowerCase() ?? '',
    datasetCount: item.datasets.length,
    calculatedCount: item.usedByCalculated.length,
    dashboards: item.usedBy.dashboards,
    analyses: item.usedBy.analyses,
    visuals: item.usedBy.visuals,
  }));
}

/** `needle` comes trimmed and lower-cased: the column, its description, its table or a dataset. */
export const columnMatches = (row: ColumnRow, needle: string) =>
  row.name.toLowerCase().includes(needle) ||
  row.description.toLowerCase().includes(needle) ||
  row.table.toLowerCase().includes(needle) ||
  row.datasets.some((dataset) => dataset.name.toLowerCase().includes(needle));

/** Why a column is the kind it is, in a sentence, with what to do about it. */
export function describeColumnTie(item: ColumnCatalogItem): string {
  const smus = item.smus;
  if (!smus) {
    return "No dataset holding this column matched a SMUS table. Run the SMUS export, or check the dataset's source table.";
  }
  switch (smus.match) {
    case 'normalized':
      return `Matched to ${smus.name}.${smus.columnName}, which SMUS spells differently.`;
    case 'listing-only':
      return `Its dataset reads ${smus.name}, but this is not one of the ${smus.listingColumnCount} columns that table names in SMUS.`;
    case 'no-schema':
      return `Its dataset reads ${smus.name}, which publishes no column list in SMUS.`;
    default:
      return `Matched to ${smus.name}.${smus.columnName}.`;
  }
}
