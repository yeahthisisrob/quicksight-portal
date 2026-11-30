/**
 * The access check in a word, and the things to fix, in the order a person
 * fixes them: the stack's write access, then the projects the role cannot
 * see into, then the Lake Formation grants.
 */
import type {
  MetadataSyncAccess,
  MetadataSyncDatabaseAccess,
} from '@/shared/api/modules/metadataSync';

type Tone = 'success' | 'warning' | 'error' | 'pending';

/** What one database's read or write answer looks like on the card. */
export const ACCESS_TONE: Record<
  MetadataSyncDatabaseAccess['write'],
  { type: Tone; label: string }
> = {
  yes: { type: 'success', label: 'Yes' },
  some: { type: 'warning', label: 'Some tables' },
  no: { type: 'error', label: 'No' },
  iam: { type: 'success', label: 'By IAM' },
  unknown: { type: 'pending', label: 'Unknown' },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Picked projects the role found no tables in: almost always a missing membership. */
export const unseenProjects = (access: MetadataSyncAccess) =>
  access.projects.filter((p) => p.picked && (p.assets === 0 || p.problem));

export const ungranted = (access: MetadataSyncAccess) =>
  access.databases.filter(
    (d) => d.read === 'no' || d.read === 'some' || d.write === 'no' || d.write === 'some'
  );

export function accessSummary(access: MetadataSyncAccess): { tone: Tone; label: string } {
  const issues = [
    ...(access.writesDeployed ? [] : ['writing is not deployed']),
    ...(unseenProjects(access).length
      ? [`${plural(unseenProjects(access).length, 'project')} the role cannot see into`]
      : []),
    ...(ungranted(access).length
      ? [`${plural(ungranted(access).length, 'database')} to grant`]
      : []),
  ];
  if (issues.length > 0) {
    return { tone: 'warning', label: issues.join(', ').replace(/^./, (c) => c.toUpperCase()) };
  }
  if (access.databases.length === 0) {
    return { tone: 'pending', label: 'Nothing in scope yet' };
  }
  if (access.databases.some((d) => d.read === 'unknown' || d.write === 'unknown')) {
    return { tone: 'pending', label: 'Some databases could not be checked' };
  }
  return {
    tone: 'success',
    label: `Ready: the role can read and write all ${plural(access.databases.length, 'database')}`,
  };
}
