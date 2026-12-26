// What goes along with a remote, and adding one again.
//
// `git remote remove` takes more than an address. The remote-tracking branches
// go, and so does every setting that names the remote: which of its branches a
// local branch follows, and which remote to push to. No reflog has any of that,
// so it is written down before the remote goes.
//
// Adding one again only ever adds, like everything that is brought back. A
// remote that has the name by then stays as it is, and so does a local branch
// that follows something else by then.
import { withoutSignIn } from '../git/remote';
import { readRemoteConfig, remoteNameArg, remoteUrlArg } from '../git/remotes';
import type { RemoteConfig } from '../git/remotes';
import { runGitCommand, tryGitCommand } from '../git/run';
import { HEADS, readRefs, readSubjects, reason, REMOTES, remoteStateOf } from './bring-back';
import type { CaptureInput } from './recovery';
import type { BringBackResult, RecordedRemote, RecoveryPoint } from '../../shared/recovery-types';

/**
 * The settings of a remote that are written down: where it is, and what a fetch
 * or a push does there. Any other, such as `proxy` or `uploadpack`, can hold a
 * password or a command, so only its name is.
 */
const SETTINGS: ReadonlySet<string> = new Set([
  'url',
  'pushurl',
  'fetch',
  'push',
  'prune',
  'prunetags',
  'tagopt',
  'mirror',
  'promisor',
  'partialclonefilter',
  'skipfetchall',
  'skipdefaultupdate',
  'followremotehead',
  'gh-resolved'
]);

/** `remote.<name>.url`. A name can have dots in it, and a setting cannot. */
const KEY = /^(remote|branch)\.(.+)\.([^.]+)$/s;

const REMOTE_AND_BRANCHES = { local: true, pattern: '^(remote|branch)\\.' } as const;

/** What a recovery point holds about a remote, besides the usual. */
type RemoteRecord = Required<Pick<CaptureInput, 'remote' | 'knownRefs'>>;

/** The address as it may be written down and added again. Null when it may not. */
function recordableUrl(url: string): string | null {
  try {
    const address = withoutSignIn(url);
    return address === null ? null : remoteUrlArg(address);
  } catch {
    return null;
  }
}

/** Whether a fetch refspec, such as `+refs/heads/*:refs/remotes/origin/*`, writes this ref. */
export function fetchesInto(refspec: string, ref: string): boolean {
  const separator = refspec.indexOf(':');
  if (separator === -1) {
    return false;
  }

  const [start = '', end] = refspec.slice(separator + 1).split('*');
  return end === undefined
    ? ref === start
    : ref.length >= start.length + end.length && ref.startsWith(start) && ref.endsWith(end);
}

/**
 * Everything `git remote remove` is about to take, to be recorded first.
 *
 * Only the repository's own config counts, because that is all git removes a
 * remote from.
 */
export async function recordRemote(repoPath: string, name: string): Promise<RemoteRecord> {
  const [config, refs] = await Promise.all([
    readRemoteConfig(repoPath, REMOTE_AND_BRANCHES),
    readRefs(repoPath, REMOTES)
  ]);

  const settings: Record<string, string[]> = {};
  const leftOut = new Set<string>();
  const followers: Record<string, string[]> = {};
  const pushers: string[] = [];

  for (const [key, found] of config) {
    const [, section, owner = '', setting = ''] = KEY.exec(key) ?? [];
    // A key with no value at all is how git writes a plain "true".
    const values = found.map((value) => value ?? 'true');

    if (section === 'remote' && owner === name) {
      const isUrl = setting === 'url' || setting === 'pushurl';
      const kept = isUrl ? values.map(recordableUrl).filter((url) => url !== null) : values;

      if (!SETTINGS.has(setting) || kept.length < values.length) {
        leftOut.add(setting);
        continue;
      }
      if (kept.some((value, index) => value !== values[index])) {
        leftOut.add('sign-in');
      }
      settings[setting] = kept;
    } else if (section === 'branch' && values.at(-1) === name) {
      if (setting === 'remote') {
        followers[owner] = (config.get(`branch.${owner}.merge`) ?? []).filter(
          (merge) => merge !== null
        );
      } else if (setting === 'pushremote') {
        pushers.push(owner);
      }
    }
  }

  const knownRefs: Record<string, string> = {};
  for (const [ref, { oid, symref }] of refs ?? []) {
    if (symref === '' && settings['fetch']?.some((refspec) => fetchesInto(refspec, ref))) {
      knownRefs[ref] = oid;
    }
  }

  const remote: RecordedRemote = { name, settings, followers, pushers };
  const head = refs?.get(`${REMOTES}${name}/HEAD`)?.symref;
  if (head) {
    remote.head = head;
  }
  if (leftOut.size > 0) {
    remote.leftOut = [...leftOut];
  }
  if (config.get('remote.pushdefault')?.at(-1) === name) {
    remote.pushDefault = true;
  }
  return { remote, knownRefs };
}

/**
 * The branches a prune is about to take, under their full names.
 *
 * Git shortens the ones under `refs/remotes/` when it lists them, and a local
 * branch can be called `origin/topic` as well.
 */
export async function recordPruned(
  repoPath: string,
  name: string,
  staleRefs: readonly string[]
): Promise<RemoteRecord> {
  const refs = await readRefs(repoPath);
  const knownRefs: Record<string, string> = {};

  for (const stale of staleRefs) {
    const ref = refs?.has(`${REMOTES}${stale}`) ? `${REMOTES}${stale}` : stale;
    const target = refs?.get(ref);
    if (target !== undefined) {
      knownRefs[ref] = target.oid;
    }
  }
  return { remote: { name }, knownRefs };
}

/** Sets a key to exactly these values, whatever it held. */
async function setConfig(repoPath: string, key: string, values: readonly string[]): Promise<void> {
  for (const [index, value] of values.entries()) {
    await runGitCommand(repoPath, [
      'config',
      '--local',
      index === 0 ? '--replace-all' : '--add',
      key,
      value
    ]);
  }
}

async function restoreSettings(repoPath: string, remote: RecordedRemote): Promise<void> {
  const settings = remote.settings ?? {};

  if (settings['fetch'] === undefined) {
    // `git remote add` gives every remote a refspec, and this one had none.
    await tryGitCommand(repoPath, [
      'config',
      '--local',
      '--unset-all',
      `remote.${remote.name}.fetch`
    ]);
  }
  for (const [setting, values] of Object.entries(settings)) {
    if (SETTINGS.has(setting)) {
      await setConfig(repoPath, `remote.${remote.name}.${setting}`, values);
    }
  }
}

/**
 * Puts the remote-tracking branches back at the commits they had, in one go.
 *
 * One whose commit git has cleaned up is left out, and one that is there
 * already is left alone.
 */
async function restoreBranches(
  repoPath: string,
  point: RecoveryPoint,
  remote: RecordedRemote
): Promise<{ restored: number; lost: number }> {
  const recorded = Object.entries(point.refs).filter(([ref]) => ref.startsWith(REMOTES));
  if (recorded.length === 0) {
    return { restored: 0, lost: 0 };
  }

  const [existing, subjects] = await Promise.all([
    readRefs(repoPath, REMOTES),
    readSubjects(repoPath, recorded.map(([, oid]) => oid))
  ]);
  const absent = recorded.filter(([ref]) => existing?.has(ref) !== true);
  const restored = absent.filter(([, oid]) => subjects?.has(oid) !== false);

  await runGitCommand(repoPath, ['update-ref', '--stdin', '-z'], null, {
    input: restored.map(([ref, oid]) => `create ${ref}\0${oid}\0`).join('')
  });

  if (remote.head !== undefined && restored.some(([ref]) => ref === remote.head)) {
    await runGitCommand(repoPath, [
      'symbolic-ref',
      `${REMOTES}${remote.name}/HEAD`,
      remote.head
    ]);
  }
  return { restored: restored.length, lost: absent.length - restored.length };
}

/** Has the local branches that followed the remote follow it again. */
async function restoreFollowers(
  repoPath: string,
  config: RemoteConfig,
  remote: RecordedRemote
): Promise<string[]> {
  const branches = await readRefs(repoPath, HEADS);
  const isUnset = (branch: string, setting: string): boolean =>
    branches?.has(`${HEADS}${branch}`) === true && !config.has(`branch.${branch}.${setting}`);
  const followers: string[] = [];

  for (const [branch, merge] of Object.entries(remote.followers ?? {})) {
    if (isUnset(branch, 'remote')) {
      await setConfig(repoPath, `branch.${branch}.merge`, merge);
      await setConfig(repoPath, `branch.${branch}.remote`, [remote.name]);
      followers.push(branch);
    }
  }
  for (const branch of remote.pushers ?? []) {
    if (isUnset(branch, 'pushremote')) {
      await setConfig(repoPath, `branch.${branch}.pushRemote`, [remote.name]);
    }
  }
  if (remote.pushDefault === true && !config.has('remote.pushdefault')) {
    await setConfig(repoPath, 'remote.pushDefault', [remote.name]);
  }
  return followers;
}

/** Everything that came back with a remote, and what did not. */
function describeAdded(
  remote: RecordedRemote,
  { restored, lost }: { restored: number; lost: number },
  followers: readonly string[]
): string {
  const branches = restored === 1 ? '1 branch' : `${restored} branches`;
  // A few are named, and more than that are only counted.
  const who = followers.length > 3 ? `${followers.length} local branches` : followers.join(', ');
  const leftOut = remote.leftOut ?? [];

  return [
    `Added the remote ${remote.name} again${restored > 0 ? `, with ${branches}` : ''}.`,
    lost > 0
      ? `Git has cleaned up the commits of ${restored > 0 ? `${lost} more` : 'its branches'}. A fetch gets back what the server still has.`
      : '',
    followers.length > 0 ? `${who} ${followers.length === 1 ? 'follows' : 'follow'} it again.` : '',
    leftOut.length > 0 ? `Never saved, and so not set again: ${leftOut.join(', ')}.` : ''
  ]
    .filter((sentence) => sentence !== '')
    .join(' ');
}

/**
 * Adds a removed remote again, with what went along with it.
 *
 * Once the remote is there a refusal no longer undoes that, so what is missing
 * is said in the label. The caller holds the repository lock.
 */
export async function addRemoteAgain(
  repoPath: string,
  point: RecoveryPoint,
  remote: RecordedRemote
): Promise<BringBackResult> {
  const { name } = remote;
  const url = remote.settings?.['url']?.[0];
  const result = (outcome: BringBackResult['outcome'], label: string): BringBackResult => ({
    kind: 'remote',
    name,
    oid: '',
    outcome,
    label
  });

  const config = await readRemoteConfig(repoPath, REMOTE_AND_BRANCHES);
  const state = remoteStateOf(config, remote);
  if (state === 'present') {
    return result('present', `${name} is already set up, so there is nothing to bring back.`);
  }
  if (state === 'replaced') {
    return result(
      'replaced',
      `There is already a remote named ${name}, so it was left as it is. To get the removed one back as well, add ${url} under another name in Repository → Remotes.`
    );
  }

  try {
    await runGitCommand(repoPath, ['remote', 'add', remoteNameArg(name), remoteUrlArg(url)]);
  } catch (error) {
    return result('failed', `The remote ${name} could not be added again: ${reason(error)}`);
  }

  try {
    await restoreSettings(repoPath, remote);
    const branches = await restoreBranches(repoPath, point, remote);
    const followers = await restoreFollowers(repoPath, config, remote);
    return result('restored', describeAdded(remote, branches, followers));
  } catch (error) {
    return result(
      'restored',
      `Added the remote ${name} again, but not everything that went with it: ${reason(error)}`
    );
  }
}
