// What .github/workflows/release.yml and the release scripts have to agree on.
//
// The workflow cannot be run by a test, and a disagreement with the scripts
// only shows up during a release: a build uploaded under a name the upload
// does not look for, or a platform added to the asset table that no job
// builds. These read the workflow as text and check the names line up.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

import { fromAppRoot } from '../src/server/app-root';

const require = createRequire(import.meta.url);
const { ASSET_CATALOGUE: RELEASE_ASSETS } = require('../scripts/release-assets.js') as {
  ASSET_CATALOGUE: Record<string, { basename(version: string): string }>;
};

// Normalized: a Windows checkout has the workflow with CRLF endings.
const workflow = fs
  .readFileSync(fromAppRoot('.github', 'workflows', 'release.yml'), 'utf8')
  .replace(/\r\n/g, '\n');

/** Every path glob under an upload-artifact step's `path:`, one entry per line. */
function uploadedGlobs(): string[] {
  const globs: string[] = [];
  const lines = workflow.split(/\r?\n/);

  for (let index = 0; index < lines.length; index += 1) {
    if (!/uses: actions\/upload-artifact@/.test(lines[index] ?? '')) continue;

    for (let next = index + 1; next < lines.length; next += 1) {
      const line = lines[next] ?? '';
      if (/^\s*- (uses|name):/.test(line) || /^ {2}\w/.test(line)) break;

      const single = /^\s+path: (\S.*)$/.exec(line)?.[1];
      if (single !== undefined && single !== '|') {
        globs.push(single.trim());
        continue;
      }
      if (/^\s+path: \|$/.test(line)) {
        for (let item = next + 1; item < lines.length && /^\s{12,}\S/.test(lines[item] ?? ''); item += 1) {
          globs.push((lines[item] ?? '').trim());
        }
      }
    }
  }

  return globs;
}

const toRegExp = (glob: string) =>
  new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);

describe('the Release workflow', () => {
  it('builds every asset a release carries, under the name the upload looks for', () => {
    // Adding a platform to RELEASE_ASSETS without a job that builds it would
    // otherwise be found by the upload, at release time.
    const globs = uploadedGlobs().map(toRegExp);

    for (const [kind, spec] of Object.entries(RELEASE_ASSETS)) {
      for (const version of ['5.0.0', '5.0.0-beta.1']) {
        const expected = `dist/${spec.basename(version)}`;
        expect(
          globs.some((glob) => glob.test(expected)),
          `no build job uploads ${expected} (${kind})`
        ).toBe(true);
      }
    }
  });

  it('collects every build job’s artifact into dist/, where the upload reads', () => {
    // A build uploaded under a name outside the pattern would never reach
    // the publish job, which would then stop on a missing file.
    const artifacts = [...workflow.matchAll(/^ {10}name: (\S+)$/gm)].map((match) => match[1]);
    const builds = artifacts.filter((name) => name !== 'release-preview');

    expect(builds.length).toBeGreaterThanOrEqual(2);
    for (const name of builds) {
      expect(name).toMatch(/^build-/);
    }
    expect(workflow).toMatch(/pattern: build-\*\n\s+path: dist\n\s+merge-multiple: true/);
  });

  it('dry-runs on pull requests that change a script the release runs', () => {
    const scripts = new Set([...workflow.matchAll(/node scripts\/([\w-]+\.js)/g)].map((match) => match[1]));
    // release-assets.js is required from inline node -e calls rather than run.
    scripts.add('release-assets.js');

    expect(scripts.size).toBeGreaterThan(3);
    for (const script of scripts) {
      expect(workflow, `${script} is run but not in the pull_request paths`).toContain(
        `      - scripts/${script}`
      );
    }
  });

  it('waits for the CI workflow that exists', () => {
    expect(workflow).toContain('--workflow ci.yml');
    expect(fs.existsSync(fromAppRoot('.github', 'workflows', 'ci.yml'))).toBe(true);
  });

  it('checks the installed Linux packages leave what the updater recognises them by', async () => {
    // The app tells a .deb and an .rpm install apart by the package manager's
    // records. If those move, the install jobs are where it shows.
    const { DPKG_FILE_LIST, LINUX_PACKAGE_NAME, RPM_DATABASES } = await import(
      '../src/main/update/install-target'
    );

    expect(DPKG_FILE_LIST.replace(LINUX_PACKAGE_NAME, '$EXECUTABLE')).toBe('/var/lib/dpkg/info/$EXECUTABLE.list');
    expect(workflow).toContain('/var/lib/dpkg/info/$EXECUTABLE.list');
    for (const database of RPM_DATABASES) {
      expect(workflow).toContain(`-d ${database} `);
    }
    expect(workflow).toMatch(/needs: \[plan, ci, windows, macos, linux, linux-install, terminal, terminal-run\]/);
  });

  it('runs every terminal package on its own system before publishing', () => {
    // Built on one runner for all six, so running each is the only check that
    // the runtime inside is the right one and starts.
    for (const [name, runner] of [
      ['Windows x64', 'windows-latest'],
      ['Windows ARM64', 'windows-11-arm'],
      ['macOS x64', 'macos-15-intel'],
      ['macOS ARM64', 'macos-latest'],
      ['Linux x64', 'ubuntu-24.04'],
      ['Linux ARM64', 'ubuntu-24.04-arm']
    ]) {
      expect(workflow).toContain(`name: ${name}, runner: ${runner}`);
    }
    expect(workflow).toContain("&& needs.terminal-run.result == 'success'");
  });

  it('uploads with a replace that the upload script confines to drafts', () => {
    expect(workflow).toContain(
      'upload-release-assets.js --version "$VERSION" --tag "$TAG" --repo "$GITHUB_REPOSITORY" --no-changelog --clobber'
    );
  });

  it('tells every script in the publish job the version it built, rather than letting it read package.json', () => {
    // A nightly's version is stamped on the build runners only, so the publish
    // job's package.json still names the last release. The first nightly run
    // failed exactly so: the upload looked for 6.0.1's files.
    const publish = workflow.slice(workflow.indexOf('\n  publish:\n'));
    const runs = [...publish.matchAll(/node scripts\/(release-notes|upload-release-assets|verify-release)\.js[^\n]*/g)];
    expect(runs.length).toBeGreaterThanOrEqual(4);
    for (const [line] of runs) {
      expect(line, line).toContain('--version "$VERSION"');
    }
  });
});

describe('nightly builds', () => {
  /** Each job's text, by its id, for the jobs at two spaces under `jobs:`. */
  function jobs(): Map<string, string> {
    const body = workflow.slice(workflow.indexOf('\njobs:\n'));
    const found = new Map<string, string>();
    const starts = [...body.matchAll(/^ {2}([\w-]+):$/gm)];
    starts.forEach((match, index) => {
      found.set(match[1]!, body.slice(match.index, starts[index + 1]?.index ?? body.length));
    });
    return found;
  }

  it('stamp every job that builds, right after installing and before compiling', () => {
    const builders = [...jobs()].filter(([, text]) => text.includes('run: npm ci'));
    expect(builders.map(([id]) => id).sort()).toEqual(['linux', 'macos', 'terminal', 'windows']);

    for (const [id, text] of builders) {
      const install = text.indexOf('run: npm ci');
      const stamp = text.indexOf('run: node scripts/nightly.cjs stamp "$VERSION"');
      const compile = text.indexOf('run: npm run compile');
      expect(stamp, `${id} has no nightly stamp`).toBeGreaterThan(install);
      expect(compile, `${id} compiles before stamping`).toBeGreaterThan(stamp);
      expect(text, id).toContain("if: needs.plan.outputs.channel == 'nightly'");
    }
  });

  it('are published only from the nightly branch, and stable releases only from main', () => {
    expect(workflow).toContain('[ "$CHANNEL" = stable ] && [ "$GITHUB_REF" != refs/heads/main ]');
    expect(workflow).toContain('[ "$CHANNEL" = nightly ] && [ "$GITHUB_REF" != refs/heads/nightly ]');
    expect(workflow).toContain('options: [stable, nightly]');
  });

  it('are checked as a nightly copy would see them, then pruned to the newest seven', () => {
    const publish = jobs().get('publish')!;
    expect(publish).toContain("if: env.MODE == 'publish' && (env.PRERELEASE == 'false' || env.CHANNEL == 'nightly')");
    expect(publish).toContain('tail -n +8 "$RUNNER_TEMP/nightlies.txt"');
    // Only nightly tags are ever deleted.
    expect(publish).toContain("grep -E '^Release_v[0-9]+\\.[0-9]+\\.[0-9]+-nightly\\.[0-9]{8}\\.[0-9]+$'");
  });
});
