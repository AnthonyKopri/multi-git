import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

import {
  CHECKSUM_ASSET,
  assetBasename,
  compareBuildVersions,
  compareVersions,
  findAsset,
  isNightlyBuild,
  isPrereleaseBuild,
  lookupChecksum,
  newerReleases,
  parseChecksumManifest,
  parseNightlyVersion,
  parseReleaseTag,
  parseVersion,
  releasePageUrl,
  selectUpdate,
  updateChannel,
  usableNightlyReleases,
  usableReleases
} from '../src/main/update/release-feed';
import type { UpdateArtifact } from '../src/main/update/release-feed';

/** A release as the GitHub API returns it, with both artifacts and checksums. */
function release(
  version: string,
  overrides: Record<string, unknown> = {},
  assetNames?: string[]
): Record<string, unknown> {
  const names = assetNames ?? [
    `Multi-Git-Client-Setup-${version}.exe`,
    `Multi-Git-Client-Portable-${version}.exe`,
    CHECKSUM_ASSET
  ];

  return {
    tag_name: `Release_v${version}`,
    name: `Multi-Git ${version}`,
    body: 'Notes.',
    draft: false,
    prerelease: false,
    html_url: `https://github.com/AnthonyKopri/multi-git/releases/tag/Release_v${version}`,
    assets: names.map((name) => ({
      name,
      browser_download_url: `https://github.com/AnthonyKopri/multi-git/releases/download/Release_v${version}/${name}`
    })),
    ...overrides
  };
}

function pick(releases: unknown[], currentVersion: string, kind: UpdateArtifact = 'installer') {
  return selectUpdate({ releases, currentVersion, installKind: kind });
}

describe('release tag parsing', () => {
  it('accepts exactly the tags the release script produces', () => {
    expect(parseReleaseTag('Release_v3.2.0')).toEqual([3, 2, 0]);
    expect(parseReleaseTag('Release_v10.0.14')).toEqual([10, 0, 14]);
  });

  it('rejects prerelease tags structurally, without needing the prerelease flag', () => {
    expect(parseReleaseTag('Release_v3.2.0-beta.1')).toBeNull();
    expect(parseReleaseTag('Release_v3.2.0-rc1')).toBeNull();
    expect(parseReleaseTag('Release_v3.2.0-alpha')).toBeNull();
  });

  it('rejects tags that are not this project’s format', () => {
    // `Releases` is a real tag in this repository's history.
    expect(parseReleaseTag('Releases')).toBeNull();
    expect(parseReleaseTag('v3.2.0')).toBeNull();
    expect(parseReleaseTag('3.2.0')).toBeNull();
    expect(parseReleaseTag('Release_v3.2')).toBeNull();
    expect(parseReleaseTag('xRelease_v3.2.0')).toBeNull();
    expect(parseReleaseTag(42)).toBeNull();
  });
});

describe('version comparison', () => {
  it('compares numerically, not as text', () => {
    expect(compareVersions([3, 10, 0], [3, 9, 0])).toBeGreaterThan(0);
    expect(compareVersions([3, 2, 10], [3, 2, 9])).toBeGreaterThan(0);
    expect(compareVersions([3, 1, 1], [3, 1, 1])).toBe(0);
  });

  it('parses the running version, prerelease suffix and all', () => {
    expect(parseVersion('3.1.1')).toEqual([3, 1, 1]);
    expect(parseVersion('3.2.0-beta.1')).toEqual([3, 2, 0]);
    expect(parseVersion('not-a-version')).toBeNull();
    expect(isPrereleaseBuild('3.2.0-beta.1')).toBe(true);
    expect(isPrereleaseBuild('3.2.0')).toBe(false);
  });
});

describe('selecting an update', () => {
  it('offers a strictly higher release', () => {
    expect(pick([release('3.2.0')], '3.1.1')?.version).toBe('3.2.0');
  });

  it('offers nothing when the running version is current or ahead', () => {
    expect(pick([release('3.1.1')], '3.1.1')).toBeNull();
    expect(pick([release('3.0.0')], '3.1.1')).toBeNull();
  });

  it('picks the highest version, not the one listed first', () => {
    const releases = [release('3.2.0'), release('3.10.0'), release('3.9.0')];
    expect(pick(releases, '3.1.1')?.version).toBe('3.10.0');
  });

  it('drops drafts and releases flagged prerelease even when the tag looks stable', () => {
    expect(pick([release('3.2.0', { draft: true })], '3.1.1')).toBeNull();
    expect(pick([release('3.2.0', { prerelease: true })], '3.1.1')).toBeNull();
  });

  it('drops beta tags that were published as normal releases', () => {
    const beta = release('3.2.0', { tag_name: 'Release_v3.2.0-beta.1' });
    expect(pick([beta], '3.1.1')).toBeNull();
  });

  it('offers the stable release to someone running its prerelease', () => {
    expect(pick([release('3.2.0')], '3.2.0-beta.1')?.version).toBe('3.2.0');
  });

  it('skips a release that has no artifact for this build, and takes the next one down', () => {
    const installerOnly = release('3.3.0', {}, [
      'Multi-Git-Client-Setup-3.3.0.exe',
      CHECKSUM_ASSET
    ]);
    const both = release('3.2.0');

    expect(pick([installerOnly, both], '3.1.1', 'installer')?.version).toBe('3.3.0');
    // A portable user cannot use 3.3.0, so 3.2.0 is the honest answer.
    expect(pick([installerOnly, both], '3.1.1', 'portable')?.version).toBe('3.2.0');
  });

  it('tells a Mac copy only about a release that has a disk image and checksums', () => {
    const windowsOnly = release('3.3.0');
    const withMac = release('3.2.0', {}, [
      'Multi-Git-Client-Setup-3.2.0.exe',
      'Multi-Git-Client-macOS-3.2.0.dmg',
      CHECKSUM_ASSET
    ]);
    const macWithoutChecksums = release('3.4.0', {}, ['Multi-Git-Client-macOS-3.4.0.dmg']);

    // Sending a Mac user to 3.3.0's page would show them nothing to download.
    expect(pick([windowsOnly, withMac, macWithoutChecksums], '3.1.1', 'macos')?.version).toBe('3.2.0');
    expect(pick([windowsOnly], '3.1.1', 'macos')).toBeNull();
  });

  it('tells each Linux build only about a release that carries its own package', () => {
    const windowsOnly = release('3.4.0');
    const appImageOnly = release('3.3.0', {}, ['Multi-Git-Client-Linux-3.3.0-x86_64.AppImage', CHECKSUM_ASSET]);
    const allLinux = release('3.2.0', {}, [
      'Multi-Git-Client-Linux-3.2.0-x86_64.AppImage',
      'Multi-Git-Client-Linux-3.2.0-amd64.deb',
      'Multi-Git-Client-Linux-3.2.0-x86_64.rpm',
      CHECKSUM_ASSET
    ]);
    const releases = [windowsOnly, appImageOnly, allLinux];

    expect(pick(releases, '3.1.1', 'appimage')?.version).toBe('3.3.0');
    expect(pick(releases, '3.1.1', 'deb')?.version).toBe('3.2.0');
    expect(pick(releases, '3.1.1', 'rpm')?.version).toBe('3.2.0');
    expect(pick([windowsOnly], '3.1.1', 'appimage')).toBeNull();
  });

  it('refuses a release that published no checksum manifest', () => {
    const unverifiable = release('3.2.0', {}, ['Multi-Git-Client-Setup-3.2.0.exe']);
    expect(pick([unverifiable], '3.1.1')).toBeNull();
  });

  it('honours a skipped version, and stops honouring it once a higher one lands', () => {
    const skipped = { installKind: 'installer' as const, skippedVersion: '3.2.0' };
    expect(selectUpdate({ releases: [release('3.2.0')], currentVersion: '3.1.1', ...skipped })).toBeNull();
    expect(
      selectUpdate({
        releases: [release('3.2.0'), release('3.3.0')],
        currentVersion: '3.1.1',
        ...skipped
      })?.version
    ).toBe('3.3.0');
  });

  it('survives a response that is not a release list at all', () => {
    expect(usableReleases(null)).toEqual([]);
    expect(usableReleases({ message: 'Not Found' })).toEqual([]);
    expect(pick([{ tag_name: null }, 'nonsense', 7], '3.1.1')).toBeNull();
  });
});

describe('asset matching', () => {
  it('matches by exact name, so a lookalike is not selected', () => {
    const candidate = usableReleases([
      release('3.2.0', {}, [
        'Multi-Git-Client-Setup-3.2.0.exe.sig',
        'evil-Multi-Git-Client-Setup-3.2.0.exe',
        'Multi-Git-Client-Setup-3.2.0.exe',
        CHECKSUM_ASSET
      ])
    ])[0]!;

    const asset = findAsset(candidate, assetBasename('installer', '3.2.0'));
    expect(asset?.name).toBe('Multi-Git-Client-Setup-3.2.0.exe');
    expect(findAsset(candidate, 'Multi-Git-Client-Portable-3.2.0.exe')).toBeNull();
  });
});

describe('the release page a Mac copy opens', () => {
  it('is on this repository, whatever the API response claimed', () => {
    expect(releasePageUrl('Release_v3.2.0')).toBe(
      'https://github.com/AnthonyKopri/multi-git/releases/tag/Release_v3.2.0'
    );
  });

  it('cannot be steered off the tag path by what the tag contains', () => {
    // Unreachable today, since the tag has already matched RELEASE_TAG; this
    // is what keeps it harmless if that pattern ever loosens.
    const url = new URL(releasePageUrl('../../../evil?x=#y'));
    expect(url.origin).toBe('https://github.com');
    expect(url.pathname.startsWith('/AnthonyKopri/multi-git/releases/tag/')).toBe(true);
    expect(url.search).toBe('');
    expect(url.hash).toBe('');
  });
});

describe('checksum manifest', () => {
  const digest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  it('reads what writeChecksumManifest emits, CRLF included', () => {
    const manifest = parseChecksumManifest(
      `${digest}  Multi-Git-Client-Setup-3.2.0.exe\r\n\r\n${digest}  SHA256SUMS.txt\r\n`
    );
    expect(lookupChecksum(manifest, 'Multi-Git-Client-Setup-3.2.0.exe')).toBe(digest);
  });

  it('normalises case and ignores lines that are not entries', () => {
    const manifest = parseChecksumManifest(
      `# a comment\n${digest.toUpperCase()}  Multi-Git-Client-Setup-3.2.0.exe\nnot-a-digest  x.exe\n`
    );
    expect(lookupChecksum(manifest, 'Multi-Git-Client-Setup-3.2.0.exe')).toBe(digest);
    expect(manifest.has('x.exe')).toBe(false);
  });

  it('throws rather than returning nothing when the artifact is not listed', () => {
    const manifest = parseChecksumManifest(`${digest}  something-else.exe\n`);
    expect(() => lookupChecksum(manifest, 'Multi-Git-Client-Setup-3.2.0.exe')).toThrow(
      /no entry for Multi-Git-Client-Setup-3\.2\.0\.exe/
    );
  });
});

describe('agreement with the release pipeline', () => {
  // The single most important test here. The updater recognises releases by
  // names that scripts/release-assets.js decides. If a rename lands on one side
  // only, updates break for everyone already running an older build — which is
  // the one class of bug that shipping a new release cannot fix.
  const require = createRequire(import.meta.url);
  const releaseAssets = require('../scripts/release-assets.js') as {
    RELEASE_ASSETS: Record<UpdateArtifact, { basename(version: string): string }>;
    CHECKSUM_BASENAME: string;
    releaseTag(version: string): string;
  };

  it('expects the artifact names the release script actually writes', () => {
    const kinds: UpdateArtifact[] = ['installer', 'portable', 'macos', 'appimage', 'deb', 'rpm'];
    // Every asset a release carries is one some build looks for, and no build
    // looks for one the release does not carry.
    expect(Object.keys(releaseAssets.RELEASE_ASSETS).sort()).toEqual([...kinds].sort());

    for (const version of ['3.2.0', '10.0.14']) {
      for (const kind of kinds) {
        expect(assetBasename(kind, version), kind).toBe(releaseAssets.RELEASE_ASSETS[kind].basename(version));
      }
    }
  });

  it('expects the checksum manifest name the release script uploads', () => {
    expect(CHECKSUM_ASSET).toBe(releaseAssets.CHECKSUM_BASENAME);
  });

  it('parses the tag format the release script produces', () => {
    expect(parseReleaseTag(releaseAssets.releaseTag('3.2.0'))).toEqual([3, 2, 0]);
  });
});

describe('the nightly channel', () => {
  /** A nightly as the Release workflow publishes it: a prerelease. */
  function nightly(version: string, overrides: Record<string, unknown> = {}, assetNames?: string[]) {
    return release(version, { prerelease: true, ...overrides }, assetNames);
  }

  const NIGHTLY = '6.0.2-nightly.20261215.41';

  it('reads a nightly version as numbers, and nothing else as one', () => {
    expect(parseNightlyVersion(NIGHTLY)).toEqual([6, 0, 2, 20261215, 41]);
    expect(isNightlyBuild(NIGHTLY)).toBe(true);
    for (const other of ['6.0.2', '6.0.2-beta.1', '6.0.2-nightly', '6.0.2-nightly.2026121.1', '6.0.2-nightly.20261215', 42]) {
      expect(parseNightlyVersion(other), String(other)).toBeNull();
    }
    expect(updateChannel(NIGHTLY)).toBe('nightly');
    expect(updateChannel('6.0.1')).toBe('stable');
    expect(updateChannel('6.0.2-beta.1')).toBe('stable');
  });

  it('orders builds by version, then day, then run, with the release above its nightlies', () => {
    const ordered = [
      '6.0.1',
      '6.0.2-nightly.20261214.40',
      '6.0.2-nightly.20261215.9',
      '6.0.2-nightly.20261215.41',
      '6.0.2',
      '6.0.3-nightly.20261201.1'
    ];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(compareBuildVersions(ordered[i]!, ordered[i + 1]!), `${ordered[i]} < ${ordered[i + 1]}`).toBeLessThan(0);
      expect(compareBuildVersions(ordered[i + 1]!, ordered[i]!)).toBeGreaterThan(0);
    }
    expect(compareBuildVersions(NIGHTLY, NIGHTLY)).toBe(0);
    expect(compareBuildVersions('6.0.2-beta.1', '6.0.2')).toBeLessThan(0);
    expect(compareBuildVersions('not a version', '0.0.1')).toBeLessThan(0);
  });

  it('offers a nightly copy the newest later nightly', () => {
    const releases = [
      nightly('6.0.2-nightly.20261216.44'),
      nightly('6.0.2-nightly.20261217.45'),
      nightly('6.0.2-nightly.20261215.41'),
      nightly('6.0.2-nightly.20261214.39')
    ];
    expect(pick(releases, NIGHTLY)?.version).toBe('6.0.2-nightly.20261217.45');
    expect(pick(releases, '6.0.2-nightly.20261217.45')).toBeNull();
  });

  it('compares the run numerically, so run 100 follows run 99 on the same day', () => {
    const releases = [nightly('6.0.2-nightly.20261215.100')];
    expect(pick(releases, '6.0.2-nightly.20261215.99')?.version).toBe('6.0.2-nightly.20261215.100');
  });

  it('keeps a nightly copy on its channel when a stable release lands', () => {
    const releases = [release('6.0.2'), release('7.0.0'), nightly('6.0.2-nightly.20261214.39')];
    expect(pick(releases, NIGHTLY)).toBeNull();
    expect(pick([...releases, nightly('6.0.3-nightly.20261222.50')], NIGHTLY)?.version).toBe(
      '6.0.3-nightly.20261222.50'
    );
  });

  it('never offers a nightly to a stable copy, or to a beta', () => {
    const releases = [nightly('6.0.2-nightly.20261215.41'), nightly('7.0.0-nightly.20261215.42')];
    expect(pick(releases, '6.0.1')).toBeNull();
    expect(pick(releases, '6.0.2-beta.1')).toBeNull();
    expect(usableReleases(releases)).toEqual([]);
  });

  it('takes only published prereleases with exactly the nightly tag', () => {
    const lookalikes = [
      // Not marked as a prerelease: stable copies would see it as the latest
      // release on GitHub, so nightlies refuse it too.
      nightly('6.0.3-nightly.20261222.50', { prerelease: false }),
      nightly('6.0.3-nightly.20261222.51', { draft: true }),
      nightly('6.0.3-nightly.20261222.52', { tag_name: 'Release_v6.0.3-nightly.20261222.52-x' }),
      nightly('6.0.3-nightly.20261222.53', { tag_name: 'v6.0.3-nightly.20261222.53' }),
      nightly('6.0.3-beta.1')
    ];
    expect(usableNightlyReleases(lookalikes)).toEqual([]);
    expect(pick(lookalikes, NIGHTLY)).toBeNull();
    expect(usableNightlyReleases('nope')).toEqual([]);
  });

  it('needs this build’s own asset and the checksums, like any release', () => {
    const later = '6.0.2-nightly.20261216.44';
    const withoutPortable = nightly(later, {}, [`Multi-Git-Client-Setup-${later}.exe`, CHECKSUM_ASSET]);
    expect(pick([withoutPortable], NIGHTLY, 'installer')?.version).toBe(later);
    expect(pick([withoutPortable], NIGHTLY, 'portable')).toBeNull();
    expect(pick([nightly(later, {}, [`Multi-Git-Client-Setup-${later}.exe`])], NIGHTLY)).toBeNull();
  });

  it('honours a skipped nightly', () => {
    const releases = [nightly('6.0.2-nightly.20261216.44')];
    expect(
      selectUpdate({ releases, currentVersion: NIGHTLY, installKind: 'installer', skippedVersion: '6.0.2-nightly.20261216.44' })
    ).toBeNull();
  });

  it('lists newer releases newest first, for the terminal edition', () => {
    const releases = [nightly('6.0.2-nightly.20261216.44'), nightly('6.0.2-nightly.20261217.45'), release('6.0.2')];
    expect(newerReleases(releases, NIGHTLY).map((candidate) => candidate.version)).toEqual([
      '6.0.2-nightly.20261217.45',
      '6.0.2-nightly.20261216.44'
    ]);
    expect(newerReleases(releases, '6.0.1').map((candidate) => candidate.version)).toEqual(['6.0.2']);
    expect(newerReleases(releases, 'garbage')).toEqual([]);
  });

  it('opens a nightly’s own release page on a Mac', () => {
    const candidate = pick([nightly('6.0.2-nightly.20261216.44', {}, [
      assetBasename('macos', '6.0.2-nightly.20261216.44'),
      CHECKSUM_ASSET
    ])], NIGHTLY, 'macos');
    expect(releasePageUrl(candidate!.tag)).toBe(
      'https://github.com/AnthonyKopri/multi-git/releases/tag/Release_v6.0.2-nightly.20261216.44'
    );
  });

  it('agrees with the version scripts/nightly.cjs makes', () => {
    const require = createRequire(import.meta.url);
    const script = require('../scripts/nightly.cjs') as {
      nightlyVersion(options: { packageVersion: string; released: boolean; date: string; run: string }): string;
      isNightlyVersion(version: string): boolean;
    };
    const releaseAssets = require('../scripts/release-assets.js') as { releaseTag(version: string): string };

    const made = script.nightlyVersion({ packageVersion: '6.0.1', released: true, date: '20261215', run: '41' });
    expect(made).toBe(NIGHTLY);
    expect(isNightlyBuild(made)).toBe(true);
    expect(usableNightlyReleases([nightly(made, { tag_name: releaseAssets.releaseTag(made) })])).toHaveLength(1);
    for (const version of ['6.0.2', '6.0.2-beta.1', '6.0.2-nightly.20261215', NIGHTLY, '6.0.2-nightly.20261215.41.1']) {
      expect(script.isNightlyVersion(version), version).toBe(isNightlyBuild(version));
    }
  });
});
