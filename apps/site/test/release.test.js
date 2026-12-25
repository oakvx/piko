import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestInstaller, megabytes, pickInstaller } from '../src/release.js';

const sum = 'ab'.repeat(32);
const asset = (name, extra = {}) => ({
  name,
  size: 34500000,
  updated_at: '2026-12-05T10:00:00Z',
  digest: `sha256:${sum}`,
  browser_download_url: `https://github.com/oakvx/piko/releases/download/t/${name}`,
  ...extra,
});
const release = (...assets) => ({ draft: false, prerelease: true, assets });

test('takes the newest installer and nothing else', () => {
  const file = pickInstaller([
    release(asset('sbom.json')),
    release(asset('Piko-2-setup.exe.sha256'), asset('Piko-2-windows-x64-setup.exe')),
    release(asset('Piko-1-windows-x64-setup.exe')),
  ]);
  assert.equal(file.name, 'Piko-2-windows-x64-setup.exe');
  assert.equal(file.sha256, sum);
});

test('refuses drafts, foreign links and nonsense', () => {
  assert.equal(pickInstaller([{ ...release(asset('Piko-3-setup.exe')), draft: true }]), null);
  assert.equal(pickInstaller([release(asset('Piko-3-setup.exe', { browser_download_url: 'https://example.com/Piko-3-setup.exe' }))]), null);
  assert.equal(pickInstaller([release(asset('Piko-3-setup.exe', { digest: 'md5:1' }))]).sha256, null);
  for (const bad of [null, {}, [], [{}]]) assert.equal(pickInstaller(bad), null);
});

test('a failed request is an answer, not a crash', async () => {
  assert.equal(
    await latestInstaller(async () => {
      throw new Error('offline');
    }),
    null,
  );
  assert.equal(await latestInstaller(async () => ({ ok: false })), null);
  assert.equal(megabytes(34512345, 'it'), '34,5 MB');
});
