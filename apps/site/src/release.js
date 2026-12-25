/* Asks GitHub which installer is the latest. Runs only after the visitor presses the button. */
const API = 'https://api.github.com/repos/oakvx/piko/releases?per_page=10';

export function pickInstaller(releases) {
  if (!Array.isArray(releases)) return null;
  for (const r of releases) {
    if (r.draft) continue;
    const a = r.assets?.find((x) => /-setup\.exe$/i.test(x.name));
    if (a && /^https:\/\/github\.com\/oakvx\/piko\//.test(a.browser_download_url)) {
      return {
        name: a.name,
        size: a.size,
        date: a.updated_at ?? r.published_at,
        url: a.browser_download_url,
        sha256: /^sha256:([0-9a-f]{64})$/.exec(a.digest ?? '')?.[1] ?? null,
      };
    }
  }
  return null;
}

export async function latestInstaller(get = fetch) {
  try {
    const r = await get(API, { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(8000) });
    return r.ok ? pickInstaller(await r.json()) : null;
  } catch {
    return null;
  }
}

export const megabytes = (bytes, lang) => `${(bytes / 1e6).toLocaleString(lang, { maximumFractionDigits: 1 })} MB`;
