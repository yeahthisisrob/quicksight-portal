import { SmusGate } from '@/entities/smus';
import { CatalogTabsPage } from '@/features/data-catalog';
import { DescriptionsView } from '@/features/metadata-sync';

/**
 * The catalog, field-first: calculated fields and their lineage, columns tied
 * to SMUS, the per-project SMUS assets - only with an active project - and
 * the table and column descriptions the metadata sync keeps in step.
 */
export default function DataCatalogPage() {
  return (
    <SmusGate subject="The catalog">
      <CatalogTabsPage descriptions={<DescriptionsView />} />
    </SmusGate>
  );
}
