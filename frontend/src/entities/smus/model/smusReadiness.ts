/**
 * Why a SMUS project list came back empty, in words, for the page that
 * shows it.
 */
import type { SmusProjectDiagnostics } from '@/shared/api/modules/settings';

/** One paragraph on why the project list came back empty, for an empty state. */
/**
 * The columns a listing publishes are what the catalog ties a QuickSight column
 * back to, so a sweep that found none is worth saying out loud: it looks in the
 * catalog like the columns have nothing to do with SMUS.
 */
function describeSchemas(d: SmusProjectDiagnostics): string {
  if (d.listings === 0 || d.listingsWithColumns === undefined) {
    return '';
  }
  if (d.listingsWithColumns > 0) {
    return `${d.listingsWithColumns} of ${d.listings} listings published a column list.`;
  }
  const forms = d.formNames?.length ? ` They carry ${d.formNames.join(', ')}.` : '';
  return `No listing published a column list, so no column can be tied back to SMUS.${forms}`;
}

export function describeProjectDiagnostics(
  d: SmusProjectDiagnostics | undefined
): string | undefined {
  if (!d) {
    return undefined;
  }
  return [
    `Looked in domain ${d.domainId} (${d.region}): ${d.fromListProjects} from ListProjects, ${d.listings} published listings, ${d.publishers} publishers.`,
    d.listProjectsError ? `ListProjects failed: ${d.listProjectsError}` : '',
    d.listingsError ? `SearchListings failed: ${d.listingsError}` : '',
    d.listings === 0 && !d.listingsError
      ? 'No published listings, so there is nothing to derive projects from: check the domain id and region, and that assets are published.'
      : '',
    d.listingsFallback
      ? `Per-project listing filter refused (${d.listingsFallback}); the whole domain was swept instead.`
      : '',
    describeSchemas(d),
    d.roleArn ? `Calling DataZone as ${d.roleArn} (domain profile: ${d.profileStatus}).` : '',
    d.profileStatus === 'not found'
      ? 'That role has no user profile in the domain, so it is a member of nothing: run `just smus-grant <domain>` or add the role in the SMUS console.'
      : d.fromListProjects === 0 && !d.listProjectsError
        ? 'The role is known to the domain but is a member of no project: add it to the projects it should read (`just smus-grant <domain>` does this too).'
        : '',
  ]
    .filter(Boolean)
    .join(' ');
}
