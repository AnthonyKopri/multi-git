// scripts/nightly.cjs: the version a nightly build gets, and the stamp that
// turns a checkout into one on the Release workflow's runners.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { fromAppRoot } from '../src/server/app-root';

interface NightlyScript {
  nightlyVersion(options: { packageVersion: string; released: boolean; date: string; run: string | number }): string;
  isNightlyVersion(version: unknown): boolean;
  stamp(version: string, root?: string): string[];
}

const require = createRequire(import.meta.url);
const nightly = require('../scripts/nightly.cjs') as NightlyScript;

const ICONS = ['multi-git-logo.ico', 'multi-git-logo.png', 'multi-git_icon.svg'];

describe('the nightly version', () => {
  it('is the next patch while package.json names a released version', () => {
    expect(nightly.nightlyVersion({ packageVersion: '6.0.1', released: true, date: '20261215', run: 41 })).toBe(
      '6.0.2-nightly.20261215.41'
    );
  });

  it('is the prepared version itself once the next release is prepared', () => {
    expect(nightly.nightlyVersion({ packageVersion: '6.1.0', released: false, date: '20261215', run: '7' })).toBe(
      '6.1.0-nightly.20261215.7'
    );
  });

  it('refuses what would not sort, or not parse', () => {
    const base = { packageVersion: '6.0.1', released: true, date: '20261215', run: 1 };
    expect(() => nightly.nightlyVersion({ ...base, packageVersion: '6.0.1-beta.1' })).toThrow(/x\.y\.z/);
    expect(() => nightly.nightlyVersion({ ...base, date: '2026-12-15' })).toThrow(/YYYYMMDD/);
    expect(() => nightly.nightlyVersion({ ...base, run: 0 })).toThrow(/positive/);
    expect(() => nightly.nightlyVersion({ ...base, run: '4a' })).toThrow(/positive/);
  });
});

describe('stamping a checkout as a nightly', () => {
  let root: string | null = null;

  afterEach(() => {
    if (root) fs.rmSync(root, { recursive: true, force: true });
    root = null;
  });

  function checkout(): string {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-git-nightly-'));
    fs.mkdirSync(path.join(root, 'docs', 'images', 'nightly'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'package.json'),
      '{\r\n  "name": "multi-git-client",\r\n  "version": "6.0.1",\r\n  "private": true\r\n}\r\n'
    );
    fs.writeFileSync(
      path.join(root, 'package-lock.json'),
      JSON.stringify(
        {
          name: 'multi-git-client',
          version: '6.0.1',
          lockfileVersion: 3,
          packages: { '': { name: 'multi-git-client', version: '6.0.1' }, 'node_modules/x': { version: '1.0.0' } }
        },
        null,
        2
      ) + '\n'
    );
    for (const icon of ICONS) {
      fs.writeFileSync(path.join(root, 'docs', 'images', icon), `stable ${icon}`);
      fs.writeFileSync(path.join(root, 'docs', 'images', 'nightly', icon), `nightly ${icon}`);
    }
    return root;
  }

  it('writes the version and swaps in every nightly icon', () => {
    const dir = checkout();
    const icons = nightly.stamp('6.0.2-nightly.20261215.41', dir);

    expect(icons.sort()).toEqual([...ICONS].sort());
    const pkgText = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
    expect(JSON.parse(pkgText)).toEqual({ name: 'multi-git-client', version: '6.0.2-nightly.20261215.41', private: true });
    // The file keeps its line endings, so the stamp is the only difference.
    expect(pkgText).toContain('\r\n');
    const lock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf8'));
    expect(lock.version).toBe('6.0.2-nightly.20261215.41');
    expect(lock.packages[''].version).toBe('6.0.2-nightly.20261215.41');
    expect(lock.packages['node_modules/x'].version).toBe('1.0.0');
    for (const icon of ICONS) {
      expect(fs.readFileSync(path.join(dir, 'docs', 'images', icon), 'utf8')).toBe(`nightly ${icon}`);
    }
  });

  it('refuses a version that is not a nightly, before changing anything', () => {
    const dir = checkout();
    expect(() => nightly.stamp('6.0.2', dir)).toThrow(/not a nightly version/);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version).toBe('6.0.1');
  });

  it('refuses a nightly icon that would replace nothing', () => {
    const dir = checkout();
    fs.writeFileSync(path.join(dir, 'docs', 'images', 'nightly', 'renamed-logo.png'), 'x');
    expect(() => nightly.stamp('6.0.2-nightly.20261215.41', dir)).toThrow(/replaces nothing/);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version).toBe('6.0.1');
    expect(fs.readFileSync(path.join(dir, 'docs', 'images', ICONS[0]!), 'utf8')).toBe(`stable ${ICONS[0]}`);
  });
});

describe('the nightly icons in this repository', () => {
  const images = fromAppRoot('docs', 'images');
  const nightlyImages = path.join(images, 'nightly');

  it('are exactly the regular icons, by name', () => {
    expect(fs.readdirSync(nightlyImages).sort()).toEqual([...ICONS].sort());
  });

  it('differ from the regular ones', () => {
    for (const icon of ICONS) {
      expect(fs.readFileSync(path.join(nightlyImages, icon)).equals(fs.readFileSync(path.join(images, icon))), icon).toBe(
        false
      );
    }
  });

  it('keep the regular logo, with a crescent shadow and stars added behind the arrows', () => {
    const regular = fs.readFileSync(path.join(images, 'multi-git_icon.svg'), 'utf8').replace(/\r\n/g, '\n');
    const starry = fs.readFileSync(path.join(nightlyImages, 'multi-git_icon.svg'), 'utf8').replace(/\r\n/g, '\n');
    const paths = (svg: string) => [...svg.matchAll(/<path fill="#6A69EB"[^>]*\/>/g)].map((match) => match[0]);

    expect(paths(starry)).toEqual(paths(regular));
    expect(paths(regular)).toHaveLength(2);
    // The circle first, then its shadow, then the stars, then the arrows on
    // top of them.
    const shadow = starry.indexOf('<path fill="#292B6A"');
    expect(starry.indexOf('<circle cx="1024"')).toBeLessThan(shadow);
    expect(shadow).toBeLessThan(starry.indexOf('fill="#F1F0FF"'));
    // The light is at the top left, and the arrows are moved towards it, onto
    // the middle of the moon's lit part.
    expect(starry).toMatch(/<g transform="translate\(-(\d+(?:\.\d+)?) -\1\)">\s*<path fill="#6A69EB"/);
    expect(starry.lastIndexOf('fill="#F1F0FF"')).toBeLessThan(starry.indexOf('fill="#6A69EB"'));
  });

  it('give Windows every size it shows, each as a PNG', () => {
    const ico = fs.readFileSync(path.join(nightlyImages, 'multi-git-logo.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const sizes: number[] = [];
    for (let i = 0; i < ico.readUInt16LE(4); i++) {
      const entry = 6 + 16 * i;
      const size = ico.readUInt8(entry) || 256;
      const offset = ico.readUInt32LE(entry + 12);
      expect(ico.subarray(offset + 1, offset + 4).toString('ascii'), `${size}px`).toBe('PNG');
      expect(ico.readUInt32BE(offset + 16), `${size}px width`).toBe(size);
      sizes.push(size);
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });

  it('give Linux the same 512 px PNG the regular build has', () => {
    const png = fs.readFileSync(path.join(nightlyImages, 'multi-git-logo.png'));
    const regular = fs.readFileSync(path.join(images, 'multi-git-logo.png'));
    expect(png.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(regular.readUInt32BE(16));
    expect(png.readUInt32BE(20)).toBe(regular.readUInt32BE(20));
  });
});
