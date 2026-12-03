import { CatalogTabsPage } from '@/features/data-catalog';
import { CatalogExplorer } from '@/widgets/catalog-explorer';

/**
 * The catalog: the explorer first (every table, column and dataset in one
 * list, from the lake to the dashboards that read it), then calculated
 * fields and their lineage, and the per-project SMUS assets in full. It
 * opens without SageMaker Unified Studio too, on what QuickSight has; the
 * SMUS section says how to connect it.
 */
export default function DataCatalogPage() {
  return <CatalogTabsPage explore={<CatalogExplorer />} />;
}
