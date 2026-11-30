/**
 * What a metadata sync covers, worked out the same way for a pass and for
 * the access check: every table asset of each project picked to sync,
 * published or not, and, when Settings says so, the published listings the
 * portal itself reads (its SMUS export). The two are separate choices: the
 * portal may read only a few contract projects while the sync keeps the
 * text of many more in step.
 */
import type { DataZoneAdapter, ProjectAsset } from '../../../adapters/aws/DataZoneAdapter';
import type { MetadataSyncConfig } from '../../../shared/config/metadataSyncConfig';
import type { SmusSnapshot } from '../../../shared/services/smus/SmusSnapshot';
import { errorMessage } from '../../../shared/utils/errorMessage';
import type { ScopeProject } from '../lib/scopeGroups';

export interface ResolvedScope {
  assets: ProjectAsset[];
  projects: ScopeProject[];
  /** What could not be read while finding the scope, in words. */
  problems: string[];
}

type Note = (level: 'info' | 'warn', message: string) => Promise<void> | void;

export async function resolveScope(input: {
  config: Pick<MetadataSyncConfig, 'projectIds' | 'includeListings'>;
  snapshot: Pick<SmusSnapshot, 'listings' | 'projects'> | null;
  dataZone: Pick<DataZoneAdapter, 'listProjectAssets'>;
  domainId: string;
  note?: Note;
}): Promise<ResolvedScope> {
  const { config, snapshot, dataZone, domainId } = input;
  const note: Note = input.note ?? (() => undefined);
  const projectName = (id: string) => snapshot?.projects.find((p) => p.id === id)?.name ?? id;
  const assets: ProjectAsset[] = [];
  const projects = new Map<string, ScopeProject>();
  const problems: string[] = [];

  if (config.includeListings) {
    if (!snapshot) {
      problems.push(
        "The portal's published listings are included, but no SMUS export has run: run it from Operations."
      );
    }
    for (const listing of snapshot?.listings ?? []) {
      if (!listing.table) continue;
      assets.push({
        assetId: listing.assetId,
        name: listing.name,
        ...(listing.owningProjectId ? { projectId: listing.owningProjectId } : {}),
        table: listing.table,
      });
      if (!listing.owningProjectId) continue;
      const project = projects.get(listing.owningProjectId) ?? {
        projectId: listing.owningProjectId,
        name: projectName(listing.owningProjectId),
        picked: false,
        assets: 0,
      };
      project.assets += 1;
      projects.set(listing.owningProjectId, project);
    }
    await note('info', `The portal's published listings: ${assets.length} tables`);
  }

  for (const projectId of config.projectIds) {
    const name = projectName(projectId);
    const project: ScopeProject = { projectId, name, picked: true, assets: 0 };
    projects.set(projectId, project);
    try {
      const owned = await dataZone.listProjectAssets(domainId, projectId);
      assets.push(...owned);
      project.assets = owned.length;
      await note('info', `Project ${name}: ${owned.length} table assets`);
      if (owned.length === 0) {
        // DataZone answers a non-member's search with nothing, not a refusal.
        await note('warn', `Project ${name} has no table assets the portal's role can see`);
      }
    } catch (error) {
      const reason = `The assets of project ${name} could not be listed: ${errorMessage(error)}`;
      problems.push(reason);
      project.problem = reason;
      await note('warn', reason);
    }
  }
  return { assets, projects: [...projects.values()], problems };
}
