// Choosing which GitHub release, if any, this copy should update to.
//
// No I/O: this module is handed the parsed JSON and returns a decision, so the
// interesting part — which tags count, which asset belongs to which build, and
// what the checksum manifest says — is testable without a network or Electron.
//
// The tag pattern is the whole beta story. Releases are tagged `Release_v1.2.3`
// by scripts/release-assets.js, so a prerelease would be tagged
// `Release_v1.2.3-beta.1`, which this rejects structurally. Nothing has to
// trust GitHub's `prerelease` flag being set correctly — though that flag is
// honoured too, as a second filter.
//
// Nightly builds are the one prerelease with a channel of their own. A copy
// whose version is `x.y.z-nightly.YYYYMMDD.N` (scripts/nightly.cjs) looks only
// at releases tagged `Release_v<that version>` and marked as prereleases, and a
// stable copy never sees them: two patterns, each anchored, and neither
// matching the other's tags.

/** The repository releases are read from. A constant: never configurable. */
export const UPDATE_REPO = 'AnthonyKopri/multi-git';

export const RELEASES_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=30`;

/** Basename of the checksum manifest scripts/release-assets.js uploads. */
export const CHECKSUM_ASSET = 'SHA256SUMS.txt';

/**
 * Exactly the tags scripts/release-assets.js `releaseTag()` produces.
 *
 * Anchored and with no prerelease branch on purpose. `Release_v3.2.0-beta.1`,
 * `v3.2.0`, and the stray bare `Releases` tag in this repository's history all
 * fail to match, which is how betas stay out of the update path.
 */
const RELEASE_TAG = /^Release_v(\d+)\.(\d+)\.(\d+)$/;

/**
 * The version this build reports about itself.
 *
 * Lenient about a prerelease suffix where the tag pattern is strict, because
 * scripts/release.js accepts `x.y.z-prerelease` as a version to build. Someone
 * running `3.2.0-beta.1` must still be offered `3.2.0`, so the suffix is
 * captured rather than rejected — see `isPrereleaseBuild`.
 */
const BARE_VERSION = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

/** A nightly build's version, as scripts/nightly.cjs makes it. */
const NIGHTLY_VERSION = /^(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/;

/** Exactly the tags a nightly build is published under. */
const NIGHTLY_TAG = /^Release_v((\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+))$/;

export type Version = readonly [number, number, number];

/** major, minor, patch, then the build date (YYYYMMDD) and the run number. */
export type NightlyVersion = readonly [number, number, number, number, number];

/** Which releases a copy updates from: decided by its own version. */
export type UpdateChannel = 'stable' | 'nightly';

export interface GithubAsset {
  name: string;
  browser_download_url: string;
}

export interface GithubRelease {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  html_url?: unknown;
  assets?: unknown;
}

export interface ReleaseCandidate {
  version: string;
  parsed: Version;
  /** Sorts candidates of one channel: `parsed`, plus date and run for a nightly. */
  rank: readonly number[];
  channel: UpdateChannel;
  tag: string;
  name: string;
  notes: string;
  htmlUrl: string;
  assets: GithubAsset[];
}

export function parseReleaseTag(tag: unknown): Version | null {
  if (typeof tag !== 'string') {
    return null;
  }
  const match = RELEASE_TAG.exec(tag);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Parses the running app's own version, which carries no tag prefix. */
export function parseVersion(version: unknown): Version | null {
  if (typeof version !== 'string') {
    return null;
  }
  const match = BARE_VERSION.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** True for a running version like `3.2.0-beta.1`, which 3.2.0 supersedes. */
export function isPrereleaseBuild(version: unknown): boolean {
  if (typeof version !== 'string') {
    return false;
  }
  const match = BARE_VERSION.exec(version.trim());
  return match?.[4] !== undefined;
}

/** Field by field and numerically, so 3.10.0 sorts above 3.9.0. */
export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** `6.0.2-nightly.20261215.41` as numbers, or null for any other version. */
export function parseNightlyVersion(version: unknown): NightlyVersion | null {
  if (typeof version !== 'string') {
    return null;
  }
  const match = NIGHTLY_VERSION.exec(version.trim());
  return match
    ? [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5])]
    : null;
}

/** True for a nightly build, which updates from nightly releases only. */
export function isNightlyBuild(version: unknown): boolean {
  return parseNightlyVersion(version) !== null;
}

export function updateChannel(version: unknown): UpdateChannel {
  return isNightlyBuild(version) ? 'nightly' : 'stable';
}

/** Lexicographic over numbers; a shorter rank that is a prefix sorts first. */
function compareRanks(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const difference = a[i]! - b[i]!;
    if (difference !== 0) {
      return difference;
    }
  }
  return a.length - b.length;
}

/**
 * Orders two whole version strings, suffix included, for deciding whether one
 * build replaces another: 6.0.2-nightly.20261215.9 is above
 * 6.0.2-nightly.20261214.40, and 6.0.2 itself is above both, as semver has it.
 * Other prerelease suffixes rank below their release and equal to each other.
 * A string that is not a version at all sorts below every version.
 */
export function compareBuildVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) {
    return (left ? 1 : 0) - (right ? 1 : 0);
  }
  const base = compareVersions(left, right);
  if (base !== 0) {
    return base;
  }
  const leftPre = isPrereleaseBuild(a);
  const rightPre = isPrereleaseBuild(b);
  if (leftPre !== rightPre) {
    return leftPre ? -1 : 1;
  }
  const leftNightly = parseNightlyVersion(a);
  const rightNightly = parseNightlyVersion(b);
  if (leftNightly && rightNightly) {
    return compareRanks(leftNightly, rightNightly);
  }
  return 0;
}

export function formatVersion(version: Version): string {
  return version.join('.');
}

function toAssets(raw: unknown): GithubAsset[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const assets: GithubAsset[] = [];
  for (const entry of raw) {
    const record = entry as { name?: unknown; browser_download_url?: unknown };
    if (typeof record?.name === 'string' && typeof record?.browser_download_url === 'string') {
      assets.push({ name: record.name, browser_download_url: record.browser_download_url });
    }
  }
  return assets;
}

/** The releases that are stable, correctly tagged, and worth comparing. */
export function usableReleases(releases: unknown): ReleaseCandidate[] {
  if (!Array.isArray(releases)) {
    return [];
  }

  const candidates: ReleaseCandidate[] = [];
  for (const entry of releases as GithubRelease[]) {
    if (entry?.draft === true || entry?.prerelease === true) {
      continue;
    }

    const parsed = parseReleaseTag(entry?.tag_name);
    if (!parsed) {
      continue;
    }

    const tag = entry.tag_name as string;
    candidates.push({
      version: formatVersion(parsed),
      parsed,
      rank: parsed,
      channel: 'stable',
      tag,
      name: typeof entry.name === 'string' && entry.name.trim() !== '' ? entry.name : tag,
      notes: typeof entry.body === 'string' ? entry.body : '',
      htmlUrl: typeof entry.html_url === 'string' ? entry.html_url : '',
      assets: toAssets(entry.assets)
    });
  }

  return candidates;
}

/**
 * The nightly builds: published (not drafts), marked as prereleases, and
 * tagged exactly as the Release workflow tags them. All three are required,
 * so neither a stable release nor some other prerelease can pass for one.
 */
export function usableNightlyReleases(releases: unknown): ReleaseCandidate[] {
  if (!Array.isArray(releases)) {
    return [];
  }

  const candidates: ReleaseCandidate[] = [];
  for (const entry of releases as GithubRelease[]) {
    if (entry?.draft === true || entry?.prerelease !== true || typeof entry.tag_name !== 'string') {
      continue;
    }
    const match = NIGHTLY_TAG.exec(entry.tag_name);
    const rank = match ? parseNightlyVersion(match[1]) : null;
    if (!match || !rank) {
      continue;
    }

    const tag = entry.tag_name;
    candidates.push({
      version: match[1]!,
      parsed: [rank[0], rank[1], rank[2]],
      rank,
      channel: 'nightly',
      tag,
      name: typeof entry.name === 'string' && entry.name.trim() !== '' ? entry.name : tag,
      notes: typeof entry.body === 'string' ? entry.body : '',
      htmlUrl: typeof entry.html_url === 'string' ? entry.html_url : '',
      assets: toAssets(entry.assets)
    });
  }

  return candidates;
}

/**
 * The releases of this copy's channel that are newer than it, newest first.
 *
 * A stable copy is offered stable releases only. A `3.2.0-beta.1` build is
 * superseded by the release of 3.2.0 itself, which compares equal; every other
 * stable build needs a strictly higher version. A nightly copy is offered only
 * later nightlies: the next one after a weekly release carries that release's
 * changes, so following stable as well would only move it off its channel.
 */
export function newerReleases(releases: unknown, currentVersion: string): ReleaseCandidate[] {
  const nightly = parseNightlyVersion(currentVersion);
  if (nightly) {
    return usableNightlyReleases(releases)
      .filter((candidate) => compareRanks(candidate.rank, nightly) > 0)
      .sort((a, b) => compareRanks(b.rank, a.rank));
  }

  const current = parseVersion(currentVersion);
  if (!current) {
    return [];
  }
  const prerelease = isPrereleaseBuild(currentVersion);
  return usableReleases(releases)
    .filter((candidate) => {
      const difference = compareVersions(candidate.parsed, current);
      return difference > 0 || (difference === 0 && prerelease);
    })
    .sort((a, b) => compareRanks(b.rank, a.rank));
}

/** The release asset a build needs, named in scripts/release-assets.js. */
export type UpdateArtifact = 'installer' | 'portable' | 'macos' | 'appimage' | 'deb' | 'rpm';

export interface SelectUpdateInput {
  releases: unknown;
  currentVersion: string;
  /** Which artifact this build needs, so a release without it is skipped. */
  installKind: UpdateArtifact;
  /** Version the user chose to skip, if any. */
  skippedVersion?: string | undefined;
}

/**
 * Whether this release is usable by this build.
 *
 * `npm run release` can publish one target at a time (`release:installer`,
 * `release:portable`), so a release carrying only the installer is a real,
 * shipped shape. A portable user must fall through to the newest release that
 * actually has a portable exe rather than being offered one it cannot use.
 *
 * The same holds for a copy that downloads nothing itself, on a Mac or from a
 * Linux .deb or .rpm: a release without its package would send the user to a
 * page with nothing for them on it.
 *
 * The checksum manifest is required for the same reason the download verifies
 * against it: without one there is nothing to check, and an unverifiable
 * release is not an update this app will offer — even to a user who downloads
 * it by hand, and might check it against that manifest.
 */
function hasNeededAssets(candidate: ReleaseCandidate, installKind: UpdateArtifact): boolean {
  return (
    findAsset(candidate, assetBasename(installKind, candidate.version)) !== null &&
    findAsset(candidate, CHECKSUM_ASSET) !== null
  );
}

/**
 * The highest release of this copy's channel newer than it, or null.
 *
 * By version, not by publication date: re-publishing an old release, or a
 * patch to an older line landing after a newer one, must not offer a downgrade.
 */
export function selectUpdate(input: SelectUpdateInput): ReleaseCandidate | null {
  const best =
    newerReleases(input.releases, input.currentVersion).find((candidate) =>
      hasNeededAssets(candidate, input.installKind)
    ) ?? null;

  if (best && input.skippedVersion !== undefined && best.version === input.skippedVersion) {
    return null;
  }

  return best;
}

/** Basenames must match scripts/release-assets.js RELEASE_ASSETS exactly. */
export function assetBasename(kind: UpdateArtifact, version: string): string {
  switch (kind) {
    case 'installer':
      return `Multi-Git-Client-Setup-${version}.exe`;
    case 'portable':
      return `Multi-Git-Client-Portable-${version}.exe`;
    case 'macos':
      return `Multi-Git-Client-macOS-${version}.dmg`;
    case 'appimage':
      return `Multi-Git-Client-Linux-${version}-x86_64.AppImage`;
    case 'deb':
      return `Multi-Git-Client-Linux-${version}-amd64.deb`;
    case 'rpm':
      return `Multi-Git-Client-Linux-${version}-x86_64.rpm`;
  }
}

/**
 * The page a copy updated by hand opens for a release.
 *
 * Built from the tag rather than taken from the API's `html_url`, so the host
 * and repository are this module's constants whatever the response said. The
 * tag has already matched RELEASE_TAG or NIGHTLY_TAG, which leaves nothing in
 * it to escape; it is encoded anyway, so that stays true if a pattern loosens.
 */
export function releasePageUrl(tag: string): string {
  return `https://github.com/${UPDATE_REPO}/releases/tag/${encodeURIComponent(tag)}`;
}

/** Looks an asset up by exact name; a near-miss is a failure, not a guess. */
export function findAsset(release: ReleaseCandidate, basename: string): GithubAsset | null {
  return release.assets.find((asset) => asset.name === basename) ?? null;
}

/** `<sha256>  <basename>` per line, as writeChecksumManifest() emits it. */
export function parseChecksumManifest(text: string): Map<string, string> {
  const entries = new Map<string, string>();

  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+(\S.*)$/.exec(line.trim());
    if (match) {
      entries.set(match[2]!.trim(), match[1]!.toLowerCase());
    }
  }

  return entries;
}

/** Throws rather than returning undefined: a missing entry must stop the install. */
export function lookupChecksum(manifest: Map<string, string>, basename: string): string {
  const digest = manifest.get(basename);
  if (!digest) {
    throw new Error(`The release's checksum list has no entry for ${basename}.`);
  }
  return digest;
}
