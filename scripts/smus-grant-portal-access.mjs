#!/usr/bin/env node
/**
 * Give the portal's Lambda role a seat in a SageMaker Unified Studio domain.
 *
 * DataZone scopes ListProjects (and, in a locked-down domain, catalog reads)
 * to principals that belong to the domain and its projects. The Lambda cannot
 * grant itself that, so this runs once with a domain admin's AWS credentials:
 *
 *   1. registers the role as a domain user (CreateUserProfile, IAM_ROLE)
 *   2. adds it to each chosen project (CreateProjectMembership), read-only by
 *      default (PROJECT_CATALOG_VIEWER). A role already in a project with a
 *      weaker designation than asked (a catalog viewer, when the metadata
 *      sync needs a contributor) is moved up: DataZone has no update, so its
 *      membership is removed and made again. Its designation is never lowered.
 *
 * Usage:
 *   node scripts/smus-grant-portal-access.mjs --domain dzd_xxxx [--region us-east-1]
 *        [--projects name1,name2] [--role-arn arn:aws:iam::123:role/...]
 *        [--stack QuicksightPortalStack] [--designation PROJECT_CATALOG_VIEWER] [--dry-run]
 *
 * Without --projects every project in the domain is granted. Without
 * --role-arn the role is read from the CDK stack's LambdaExecutionRole.
 * Uses the AWS CLI so it works with whatever profile/SSO session you have.
 */
import { execFileSync } from 'node:child_process';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) =>
      a.startsWith('--')
        ? [
            a.slice(2),
            all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1],
          ]
        : null
    )
    .filter(Boolean)
);
const domain = args.domain;
const region = args.region ?? process.env.AWS_REGION ?? 'us-east-1';
const stack = args.stack ?? 'QuicksightPortalStack';
const designation = args.designation ?? 'PROJECT_CATALOG_VIEWER';
const dryRun = args['dry-run'] === 'true';
const wanted = args.projects
  ? args.projects
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  : null;

if (!domain) {
  console.error('Usage: --domain dzd_xxxx is required');
  process.exit(2);
}

// stderr is kept, not printed: a lookup expected to miss (get-user-profile on
// a role registered another way) must not show an error the script handles.
// A failure that matters is printed by its caller, or thrown with the text.
function aws(...cli) {
  const out = execFileSync('aws', [...cli, '--region', region, '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return out.trim() ? JSON.parse(out) : {};
}

const awsError = (error) => String(error.stderr || error.message || error).trim();

/** Weakest first: a membership is only ever moved up this list. */
const RANK = [
  'PROJECT_CATALOG_VIEWER',
  'PROJECT_CATALOG_CONSUMER',
  'PROJECT_CONTRIBUTOR',
  'PROJECT_OWNER',
];
const weaker = (have, want) =>
  RANK.includes(have) && RANK.includes(want) && RANK.indexOf(have) < RANK.indexOf(want);

function roleArn() {
  if (args['role-arn']) return args['role-arn'];
  // CDK suffixes logical ids with a hash (LambdaExecutionRole7E2A4D6C), so
  // match the prefix among the stack's IAM roles rather than the exact id.
  const listed = aws('cloudformation', 'list-stack-resources', '--stack-name', stack);
  const roles = (listed.StackResourceSummaries ?? []).filter(
    (r) => r.ResourceType === 'AWS::IAM::Role'
  );
  const match =
    roles.find((r) => r.LogicalResourceId.startsWith('LambdaExecutionRole')) ?? roles[0];
  if (!match?.PhysicalResourceId) {
    throw new Error(
      `No IAM role found in stack ${stack} (roles: ${roles.map((r) => r.LogicalResourceId).join(', ') || 'none'}); pass --role-arn`
    );
  }
  if (roles.length > 1) {
    console.log(
      `Roles in stack: ${roles.map((r) => r.LogicalResourceId).join(', ')} (using ${match.LogicalResourceId})`
    );
  }
  return aws('iam', 'get-role', '--role-name', match.PhysicalResourceId).Role.Arn;
}

function listProjects() {
  const items = [];
  let token;
  do {
    const page = aws(
      'datazone',
      'list-projects',
      '--domain-identifier',
      domain,
      '--max-results',
      '50',
      ...(token ? ['--next-token', token] : [])
    );
    items.push(...(page.items ?? []));
    token = page.nextToken;
  } while (token);
  return items;
}

const arn = roleArn();
console.log(`Role:     ${arn}`);
console.log(`Domain:   ${domain} (${region})`);
console.log(`Grant:    ${designation}${dryRun ? '  [dry run]' : ''}`);

// 1. domain user profile for the role
//
// get-user-profile does not always find an IAM role profile (the lookup type
// differs by how the role was registered), so a failed lookup falls through
// to create-user-profile, and "already exists" there counts as registered.
function registerProfile() {
  try {
    const existing = aws(
      'datazone',
      'get-user-profile',
      '--domain-identifier',
      domain,
      '--user-identifier',
      arn,
      '--type',
      'IAM'
    );
    console.log(`Profile:  already registered (${existing.status ?? 'ok'})`);
    return;
  } catch {
    // not found under that type; try to create
  }
  if (dryRun) {
    console.log('Profile:  would register the role as an IAM_ROLE domain user');
    return;
  }
  try {
    aws(
      'datazone',
      'create-user-profile',
      '--domain-identifier',
      domain,
      '--user-type',
      'IAM_ROLE',
      '--user-identifier',
      arn
    );
    console.log('Profile:  registered the role as an IAM_ROLE domain user');
  } catch (error) {
    const text = `${error.stderr ?? ''}${error.message ?? ''}`;
    if (/already exists|ConflictException/i.test(text)) {
      console.log('Profile:  already registered');
      return;
    }
    console.error(`Profile:  could not register the role: ${awsError(error)}`);
    process.exit(1);
  }
}
registerProfile();

/** The user profile id of each project member, resolved to its IAM ARN once. */
const arnOfUser = new Map();
function userArn(userId) {
  if (!arnOfUser.has(userId)) {
    let found = null;
    try {
      const profile = aws(
        'datazone',
        'get-user-profile',
        '--domain-identifier',
        domain,
        '--user-identifier',
        userId
      );
      found = profile.details?.iam?.arn ?? null;
    } catch {
      // not an IAM profile, or not readable: not the role
    }
    arnOfUser.set(userId, found);
  }
  return arnOfUser.get(userId);
}

/** The role's membership in a project: its user profile id and designation, or null. */
function membership(projectId) {
  let token;
  do {
    const page = aws(
      'datazone',
      'list-project-memberships',
      '--domain-identifier',
      domain,
      '--project-identifier',
      projectId,
      ...(token ? ['--next-token', token] : [])
    );
    for (const member of page.members ?? []) {
      const userId = member.memberDetails?.user?.userId;
      if (userId && userArn(userId) === arn) return { userId, designation: member.designation };
    }
    token = page.nextToken;
  } while (token);
  return null;
}

function addMember(projectId) {
  aws(
    'datazone',
    'create-project-membership',
    '--domain-identifier',
    domain,
    '--project-identifier',
    projectId,
    '--designation',
    designation,
    '--member',
    `userIdentifier=${arn}`
  );
}

// 2. project memberships
const projects = listProjects();
const targets = wanted
  ? projects.filter((p) => wanted.includes(p.name) || wanted.includes(p.id))
  : projects;
const missing = wanted
  ? wanted.filter((w) => !projects.some((p) => p.name === w || p.id === w))
  : [];
for (const name of missing) console.log(`Project:  ${name}  NOT FOUND in the domain`);

for (const project of targets) {
  const label = `${project.name} (${project.id})`;
  try {
    const current = membership(project.id);
    if (current && !weaker(current.designation, designation)) {
      console.log(`Project:  ${label}  already a member as ${current.designation}`);
      continue;
    }
    if (current) {
      if (dryRun) {
        console.log(
          `Project:  ${label}  would move up from ${current.designation} to ${designation}`
        );
        continue;
      }
      aws(
        'datazone',
        'delete-project-membership',
        '--domain-identifier',
        domain,
        '--project-identifier',
        project.id,
        '--member',
        `userIdentifier=${current.userId}`
      );
      addMember(project.id);
      console.log(`Project:  ${label}  moved up from ${current.designation} to ${designation}`);
      continue;
    }
    if (!dryRun) addMember(project.id);
    console.log(`Project:  ${label}  ${dryRun ? 'would add' : 'added'} as ${designation}`);
  } catch (error) {
    const text = awsError(error);
    if (/already|exists|ConflictException/i.test(text)) {
      console.log(`Project:  ${label}  already a member (its designation could not be read)`);
    } else {
      console.log(`Project:  ${label}  FAILED: ${text.split('\n')[0]}`);
    }
  }
}
console.log(
  `Done: ${targets.length} project(s). The portal's project picker will show them on its next load.`
);
