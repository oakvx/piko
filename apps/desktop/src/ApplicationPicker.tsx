import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApplicationWindow, InstalledApplication } from './types';

function clean(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase();
}

/** Conservative keyword recognition: suggestions never grant access or execute. */
export function suggestedApps(goal: string, windows: ApplicationWindow[]): string[] {
  const text = ` ${clean(goal)} `;
  const aliases: Record<string, string[]> = {
    'firefox.exe': ['firefox', 'mozilla'],
    'chrome.exe': ['chrome', 'google chrome'],
    'msedge.exe': ['microsoft edge', 'edge browser', 'edge'],
    'notepad.exe': ['blocco note', 'blocco notes', 'notepad'],
    'notepad++.exe': ['notepad++'],
    'code.exe': ['visual studio code', 'vs code', 'vscode'],
    'winword.exe': ['microsoft word', 'word'],
    'excel.exe': ['excel'],
    'powerpnt.exe': ['powerpoint'],
    'discord.exe': ['discord'],
    'spotify.exe': ['spotify'],
    'steam.exe': ['steam'],
    'mspaint.exe': ['paint'],
    'obs64.exe': ['obs studio'],
  };
  const matching = new Set<string>();
  for (const window of windows) {
    const tokens = aliases[window.executable] ?? [clean(window.display_name)];
    if (tokens.some(token => token.length > 2 && new RegExp(
      `(^|[^a-z0-9])${token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i',
    ).test(text))) matching.add(window.executable);
  }
  // Never suggest one application as definitive if the goal mentions two.
  return matching.size === 1 ? [...matching] : [];
}

type Props = {
  windows: ApplicationWindow[];
  installed: InstalledApplication[];
  chosen: ApplicationWindow | null;
  goal: string;
  /** Show only the windows of this program. */
  only?: string;
  fetching: boolean;
  busy: boolean;
  onSelect: (window: ApplicationWindow) => void;
  onRefresh: () => void;
  onPick: () => void;
  onLaunch: (id: string) => void;
  onClose: () => void;
};

export default function ApplicationPicker({
  windows: everyWindow, installed, chosen, goal, only, fetching, busy,
  onSelect, onRefresh, onPick, onLaunch, onClose,
}: Props) {
  const windows = useMemo(() => only ? everyWindow.filter(item => item.executable === only) : everyWindow, [everyWindow, only]);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'open' | 'installed'>('open');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmLaunch, setConfirmLaunch] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [onClose]);

  const suggested = useMemo(() => suggestedApps(goal, windows), [goal, windows]);
  const groups = useMemo(() => {
    const result = new Map<string, { name: string; exe: string; windows: ApplicationWindow[] }>();
    for (const win of windows) {
      if (!result.has(win.executable)) result.set(win.executable, {
        name: win.display_name, exe: win.executable, windows: [],
      });
      result.get(win.executable)?.windows.push(win);
    }
    return [...result.values()].filter(group => !query || clean(
      `${group.name} ${group.exe} ${group.windows.map(w => w.title).join(' ')}`,
    ).includes(clean(query))).sort((a, b) => {
      const recommended = Number(suggested.includes(b.exe)) - Number(suggested.includes(a.exe));
      if (recommended) return recommended;
      const focused = Number(b.windows.some(w => w.is_foreground)) -
        Number(a.windows.some(w => w.is_foreground));
      return focused || a.name.localeCompare(b.name);
    });
  }, [query, windows, suggested]);
  const installedFiltered = useMemo(() => installed.filter(app =>
    !query || clean(app.name).includes(clean(query))
  ).slice(0, 90), [query, installed]);

  return <div className="app-picker-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="app-picker" role="dialog" aria-modal="true" aria-labelledby="app-picker-title">
      <header className="app-picker-head">
        <div><h2 id="app-picker-title">Which window?</h2>
          <p>I will see only the one you choose.</p>
        </div>
        <button className="picker-close" type="button" onClick={onClose} aria-label="Close">×</button>
      </header>
      <div className="picker-search-row">
        <input ref={inputRef} type="search" aria-label="Search applications and windows"
          value={query} onChange={e => { setQuery(e.target.value); setExpanded(null); }}
          placeholder="Search Firefox, Notepad, Discord…" />
        <button className="quiet-button" onClick={onRefresh} type="button"
          disabled={fetching || busy}>{fetching ? 'Reading…' : 'Refresh'}</button>
      </div>
      <nav className="picker-tabs" aria-label="Where to look">
        <button type="button" aria-current={tab === 'open' ? 'true' : undefined}
          onClick={() => { setTab('open'); setQuery(''); }}>Open windows ({windows.length})</button>
        <button type="button" aria-current={tab === 'installed' ? 'true' : undefined}
          onClick={() => { setTab('installed'); setQuery(''); }}>Installed applications ({installed.length})</button>
      </nav>
      <div className="picker-scroll">
        {tab === 'open' && (groups.length ? <div className="picker-groups">
          {groups.map(group => {
            const open = expanded === group.exe || (query.length > 0 && groups.length === 1);
            const selected = chosen?.executable === group.exe;
            return <article className={`picker-group${selected ? ' picker-group--chosen' : ''}`} key={group.exe}>
              <button className="picker-group-toggle" type="button"
                onClick={() => setExpanded(open ? null : group.exe)}
                aria-expanded={open} disabled={busy}>
                <span className="picker-app-summary"><strong>{group.name}</strong>
                  <small>{group.windows.length} {group.windows.length === 1 ? 'open window' : 'open windows'}</small>
                </span>
                {suggested.includes(group.exe) && <span className="picker-hint">Suggested</span>}
                <span className="picker-chevron" aria-hidden="true" />
              </button>
              {open && <div className="picker-window-list">
                {group.windows.map(item => <button type="button"
                  className={`picker-window${chosen?.window_handle === item.window_handle ? ' picker-window--selected' : ''}`}
                  key={item.window_handle} disabled={busy} onClick={() => onSelect(item)}>
                  <strong>{item.title}</strong><small>{chosen?.window_handle === item.window_handle ? 'Chosen' : item.is_foreground ? 'In front' : 'In the background'}</small>
                </button>)}
              </div>}
            </article>;
          })}
        </div> : <div className="picker-empty"><strong>No window matches.</strong>
          <p>Start an application, or look among the installed ones.</p>
          <button type="button" className="quiet-button" onClick={() => { setTab('installed'); setQuery(''); }}>Look among the installed ones</button>
        </div>)}
        {tab === 'installed' && (installedFiltered.length ? <div className="picker-installed">
          {installedFiltered.map(app => <div className="picker-install-row" key={app.id}>
            <span className="picker-app-summary"><strong>{app.name}</strong><small>Windows Start menu</small></span>
            {confirmLaunch === app.id ? <div className="picker-launch-confirm">
              <span>Open {app.name}?</span>
              <button type="button" className="quiet-button" disabled={busy} onClick={() => { setConfirmLaunch(null); onLaunch(app.id); }}>Open it</button>
              <button type="button" className="link-button" disabled={busy} onClick={() => setConfirmLaunch(null)}>Cancel</button>
            </div> : <button type="button" className="quiet-button" disabled={busy}
              onClick={() => setConfirmLaunch(app.id)}>Open</button>}
          </div>)}
        </div> : <div className="picker-empty"><strong>No application found.</strong>
          <p>The list holds the shortcuts of the Start menu. Some portable apps may be missing.</p>
        </div>)}
      </div>
      <footer className="picker-footer">
        <p className="note">Only window names and titles. No screenshot is taken.</p>
        <button type="button" className="primary-button" onClick={onPick} disabled={busy}>Choose by clicking a window</button>
      </footer>
    </section>
  </div>;
}
