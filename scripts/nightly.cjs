'use strict';

// Nightly builds: their version, and what makes a build one.
//
//   node scripts/nightly.cjs version --date 20261215 --run 41 [--released]
//   node scripts/nightly.cjs stamp 6.0.2-nightly.20261215.41
//
// A nightly is built from the `nightly` branch by the Release workflow (see
// BUILDING.md). Its version is the next release's, with a suffix that sorts by
// day and then by run: 6.0.2-nightly.20261215.41. Semver ranks that below
// 6.0.2 itself and above every earlier nightly, which is what the in-app
// updater relies on (src/main/update/release-feed.ts), and it is tagged
// Release_v6.0.2-nightly.20261215.41 like any other release.
//
// `stamp` turns a checkout into that build, on the runner only, never in a
// commit: it writes the version into package.json and package-lock.json, and
// copies the starry icons in docs/images/nightly/ over the regular ones, which
// is where the packaging and the app's windows read them from.

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/** Keep in step with NIGHTLY_VERSION in src/main/update/release-feed.ts. */
const NIGHTLY_VERSION = /^(\d+)\.(\d+)\.(\d+)-nightly\.(\d{8})\.(\d+)$/;
const STABLE_VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

function isNightlyVersion(version) {
  return typeof version === 'string' && NIGHTLY_VERSION.test(version);
}

/**
 * The nightly version for a checkout whose package.json says `packageVersion`.
 *
 * Nightlies lead up to the next release. While package.json still names the
 * last one (`released`), that is its next patch; once the next version has
 * been prepared but not yet released, it is that version.
 */
function nightlyVersion({ packageVersion, released, date, run }) {
  const match = STABLE_VERSION.exec(String(packageVersion));
  if (!match) {
    throw new Error(`package.json says "${packageVersion}"; a nightly is built from an x.y.z version.`);
  }
  if (!/^\d{8}$/.test(String(date))) {
    throw new Error(`The build date must be YYYYMMDD, not "${date}".`);
  }
  if (!/^[1-9]\d*$/.test(String(run))) {
    throw new Error(`The run number must be a positive integer, not "${run}".`);
  }
  const [major, minor, patch] = match.slice(1).map(Number);
  return `${major}.${minor}.${released ? patch + 1 : patch}-nightly.${date}.${run}`;
}

/** Writes `version` where `JSON.parse` finds it, keeping the file's line endings. */
function rewriteJson(file, update) {
  const text = fs.readFileSync(file, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const data = JSON.parse(text);
  update(data);
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`.replace(/\n/g, eol));
}

function stamp(version, root = ROOT) {
  if (!isNightlyVersion(version)) {
    throw new Error(`"${version}" is not a nightly version (x.y.z-nightly.YYYYMMDD.N).`);
  }

  // Everything is checked before anything is written.
  const images = path.join(root, 'docs', 'images');
  const nightlyImages = path.join(images, 'nightly');
  const icons = fs.readdirSync(nightlyImages);
  const orphan = icons.find((name) => !fs.existsSync(path.join(images, name)));
  if (orphan) {
    // Nothing reads an icon by a name the regular build does not have.
    throw new Error(`docs/images/nightly/${orphan} replaces nothing in docs/images.`);
  }

  rewriteJson(path.join(root, 'package.json'), (pkg) => {
    pkg.version = version;
  });
  rewriteJson(path.join(root, 'package-lock.json'), (lock) => {
    lock.version = version;
    if (lock.packages?.['']) {
      lock.packages[''].version = version;
    }
  });
  for (const name of icons) {
    fs.copyFileSync(path.join(nightlyImages, name), path.join(images, name));
  }
  return icons;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { command, released: false, positional: [] };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--released') options.released = true;
    else if (arg === '--date') options.date = rest[++i];
    else if (arg === '--run') options.run = rest[++i];
    else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`);
    else options.positional.push(arg);
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.command === 'version') {
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    console.log(nightlyVersion({ packageVersion: version, released: options.released, date: options.date, run: options.run }));
  } else if (options.command === 'stamp') {
    const icons = stamp(options.positional[0]);
    console.log(`Stamped ${options.positional[0]}, with the nightly ${icons.join(', ')}.`);
  } else {
    throw new Error('Usage: node scripts/nightly.cjs version --date YYYYMMDD --run N [--released] | stamp <version>');
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

module.exports = { isNightlyVersion, nightlyVersion, stamp };
