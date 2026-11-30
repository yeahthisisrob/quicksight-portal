import { describe, expect, it, vi } from 'vitest';

import { resolveScope } from '../syncScope';

const snapshot = {
  projects: [
    { id: 'p-contract', name: 'Contracts' },
    { id: 'p-sales', name: 'Sales' },
  ],
  listings: [
    {
      listingId: 'l1',
      assetId: 'view-1',
      name: 'orders_v',
      assetType: 'GlueView',
      owningProjectId: 'p-contract',
      table: { database: 'published', name: 'orders_v' },
      glossaryTerms: [],
      forms: [],
    },
  ],
};
const owned = [{ assetId: 'raw-1', name: 'orders', table: { database: 'raw', name: 'orders' } }];

describe('resolveScope', () => {
  it("takes the picked projects' own tables and, when asked, the portal's listings", async () => {
    const dataZone = { listProjectAssets: vi.fn().mockResolvedValue(owned) };
    const scope = await resolveScope({
      config: { projectIds: ['p-sales'], includeListings: true },
      snapshot: snapshot as never,
      dataZone,
      domainId: 'dzd',
    });
    expect(scope.assets.map((a) => a.assetId)).toEqual(['view-1', 'raw-1']);
    expect(scope.projects.map((p) => [p.name, p.picked, p.assets])).toEqual([
      ['Contracts', false, 1],
      ['Sales', true, 1],
    ]);
  });

  it("leaves the portal's listings out when Settings says so", async () => {
    const scope = await resolveScope({
      config: { projectIds: ['p-sales'], includeListings: false },
      snapshot: snapshot as never,
      dataZone: { listProjectAssets: vi.fn().mockResolvedValue(owned) },
      domainId: 'dzd',
    });
    expect(scope.assets.map((a) => a.assetId)).toEqual(['raw-1']);
    expect(scope.projects.map((p) => p.name)).toEqual(['Sales']);
  });

  it('keeps a project that could not be listed, with why, and goes on', async () => {
    const scope = await resolveScope({
      config: { projectIds: ['p-sales'], includeListings: false },
      snapshot: null,
      dataZone: { listProjectAssets: vi.fn().mockRejectedValue(new Error('AccessDenied')) },
      domainId: 'dzd',
    });
    expect(scope.projects[0]).toMatchObject({ name: 'p-sales', assets: 0 });
    expect(scope.projects[0]?.problem).toMatch(/AccessDenied/);
    expect(scope.problems).toHaveLength(1);
  });

  it('needs the SMUS export only for the listings', async () => {
    const scope = await resolveScope({
      config: { projectIds: [], includeListings: true },
      snapshot: null,
      dataZone: { listProjectAssets: vi.fn() },
      domainId: 'dzd',
    });
    expect(scope.problems[0]).toMatch(/no SMUS export has run/);
  });
});
