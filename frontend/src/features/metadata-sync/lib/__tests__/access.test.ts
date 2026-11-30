import { describe, expect, it } from 'vitest';

import type { MetadataSyncAccess } from '@/shared/api/modules/metadataSync';

import { accessSummary, ungranted, unseenProjects } from '../access';

const db = (
  database: string,
  read: MetadataSyncAccess['databases'][number]['read'],
  write: MetadataSyncAccess['databases'][number]['write']
) => ({ database, projects: ['Sales'], tables: 3, read, write, missing: [] });

const access = (over: Partial<MetadataSyncAccess> = {}): MetadataSyncAccess => ({
  role: 'arn:aws:iam::1:role/Portal',
  writesDeployed: true,
  projects: [{ projectId: 'p', name: 'Sales', picked: true, assets: 3 }],
  databases: [db('raw', 'yes', 'yes'), db('stg', 'yes', 'iam')],
  commands: [],
  awsCli: [],
  problems: [],
  checkedAt: '2026-01-01T00:00:00Z',
  ...over,
});

describe('accessSummary', () => {
  it('is ready when everything reads and writes, by grant or by IAM', () => {
    expect(accessSummary(access())).toEqual({
      tone: 'success',
      label: 'Ready: the role can read and write all 2 databases',
    });
  });

  it('lists what to fix, in the order it is fixed', () => {
    const summary = accessSummary(
      access({
        writesDeployed: false,
        projects: [{ projectId: 'f', name: 'Finance', picked: true, assets: 0 }],
        databases: [db('raw', 'yes', 'no')],
      })
    );
    expect(summary.label).toBe(
      'Writing is not deployed, 1 project the role cannot see into, 1 database to grant'
    );
  });
});

describe('what to fix', () => {
  it('a picked project with no tables is unseen; a listings-only project is not', () => {
    const a = access({
      projects: [
        { projectId: 'f', name: 'Finance', picked: true, assets: 0 },
        { projectId: 'c', name: 'Contracts', picked: false, assets: 0 },
      ],
    });
    expect(unseenProjects(a).map((p) => p.name)).toEqual(['Finance']);
  });

  it('a database to grant is one that cannot be read or written in full', () => {
    const a = access({
      databases: [db('a', 'yes', 'yes'), db('b', 'some', 'yes'), db('c', 'yes', 'no')],
    });
    expect(ungranted(a).map((d) => d.database)).toEqual(['b', 'c']);
  });
});
