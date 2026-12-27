import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke as tauriInvoke, isTauri } from '@tauri-apps/api/core';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { PikoClient } from './client';
import wordmark from './brand/wordmark.svg';
import PikoGlyph, { PikoStage } from './PikoGlyph';
import ApplicationPicker, { suggestedApps } from './ApplicationPicker';
import TeachStepEditor from './TeachStepEditor';
import { controlName, eventWords, proofWords, recordingEnd, stepWords } from './words';
import type { AgentEvent, AgentState, ApplicationWindow, InstalledApplication, Demonstration, Health, Lens, ModelInfo, Observation, Plan, Session, Skill, TeachAnalysis } from './types';

const stateText: Record<AgentState | 'offline', string> = {
  idle: 'Ready', observing: 'Reading the window', analyzing: 'Working it out',
  planning: 'Writing a route', waiting_for_user: 'Waiting for your approval',
  executing: 'Acting on the window', verifying: 'Checking the result',
  paused: 'Paused', completed: 'Done and checked', failed: 'Stopped with an error',
  cancelled: 'Cancelled', offline: 'Not connected',
};

const LENSES: { id: Lens; title: string; says: string; note: string }[] = [
  { id: 'work', title: 'Workfield', says: 'Tell me what you need.', note: 'I read one window, propose a route and wait for you.' },
  { id: 'teach', title: 'Demonstrate', says: 'Show me how you do it.', note: 'I record one window, for as long as you allow. Never the characters you type.' },
  { id: 'skills', title: 'Library', says: 'What you have taught me.', note: 'A draft stays a draft until you have tested it.' },
  { id: 'coach', title: 'Coach', says: 'You play. I watch.', note: 'I only give advice. I press nothing and keep no pictures.' },
  { id: 'system', title: 'System', says: 'Everything runs on this computer.', note: 'Models, connection and permissions.' },
];

/** The five steps every route goes through, with the states that light each one up. */
const STEPS: { title: string; states: AgentState[] }[] = [
  { title: 'Observe', states: ['observing'] },
  { title: 'Plan', states: ['analyzing', 'planning'] },
  { title: 'Review', states: ['waiting_for_user'] },
  { title: 'Execute', states: ['executing', 'paused'] },
  { title: 'Verify', states: ['verifying', 'completed'] },
];

function Mark({ name, size = 18 }: { name: 'stop' | 'pause' | 'play' | 'eye' | 'refresh' | 'check' | 'close' | 'camera' | 'trash'; size?: number }) {
  const parts: Record<typeof name, ReactNode> = {
    stop: <rect x="5" y="5" width="10" height="10" rx="2" />,
    pause: <><path d="M7 4v12M13 4v12" /></>,
    play: <path d="m7 4 10 6-10 6z" />,
    eye: <><path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Z" /><circle cx="10" cy="10" r="2.5" /></>,
    refresh: <><path d="M17 6V2l-3 3a7 7 0 1 0 2.3 8" /><path d="M17 6h-5" /></>,
    check: <path d="m3 10 5 5 9-10" />,
    close: <><path d="M4 4l12 12M16 4 4 16" /></>,
    camera: <><path d="M2 6h3l2-2h6l2 2h3v10H2z" /><circle cx="10" cy="11" r="3" /></>,
    trash: <><path d="M3 5h14M7 5V3h6v2M5 5l1 12h8l1-12" /><path d="M8 8v6M12 8v6" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{parts[name]}</svg>;
}

/** What the set-up is doing, for a person who waits. */
const STAGES: Record<string, string> = {
  'downloading-runtime': 'Downloading Ollama', 'verifying-signature': 'Checking that Ollama is genuine', 'installing-runtime': 'Installing Ollama',
  'starting-runtime': 'Starting Ollama', 'downloading-model': 'Downloading the model',
};

/** Skills are kept under a short name: spaces become hyphens while you type. */
const shortName = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 64);

function timeString(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'Unknown time' : new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
}

function TraceCard({ item, index, session, events, focused, onFocus, frameAvailable }: { item: NonNullable<Session['plan']>['actions'][number]; index: number; session: Session; events: AgentEvent[]; focused: boolean; onFocus: (id: string) => void; frameAvailable: boolean }) {
  const verified = index < session.next_action;
  // a route that was written again starts its own count
  const currentEvents = events.filter(event => event.payload.revision === undefined || event.payload.revision === (session.route_revision ?? 0));
  const attempt = currentEvents.some((event) => event.type === 'action.requested' && event.payload.index === index);
  const verifiedEvent = [...currentEvents].reverse().find((event) => event.type === 'verification.completed' && event.payload.index === index);
  const failed = !verified && (verifiedEvent?.payload.verified === false || (attempt && session.state === 'failed'));
  const active = !verified && !failed && attempt && ['executing', 'verifying'].includes(session.state);
  return (
    <li className={`trace${verified ? ' trace--verified' : ''}${active ? ' trace--active' : ''}${failed ? ' trace--failed' : ''}${focused ? ' trace--focused' : ''}`}>
      <span className="trace-number">{verified ? <Mark name="check" size={15} /> : index + 1}</span>
      <div className="trace-body">
        <h3>{stepWords(item)}<span className="trace-flag">{verified ? 'Checked' : failed ? 'Not done' : active ? 'Now' : 'To do'}</span></h3>
        <p className="trace-proof">{proofWords(item)}</p>
        {frameAvailable && item.automation_id && <button type="button" className="link-button" aria-pressed={focused} onClick={() => onFocus(item.automation_id!)}><Mark name="eye" size={15} />{focused ? 'Shown on the picture' : 'Show it on the picture'}</button>}
      </div>
    </li>
  );
}

const EMPTY_ROUTE: Partial<Record<AgentState | 'offline', [string, string]>> = {
  observing: ['I am reading the window.', 'I touch nothing while I read.'],
  analyzing: ['I am working it out.', 'I touch nothing while I think.'],
  planning: ['I am writing the route.', 'A local model can take a few minutes. I touch nothing while I write.'],
  failed: ['I could not write a route.', 'Nothing was touched. Try saying it another way.'],
  cancelled: ['Cancelled.', 'I will not go on from here. Give me a new goal when you want.'],
  offline: ['I am not connected.', 'As soon as my engine answers, I am back.'],
};

function RouteView({ session, events, focusedTarget, onFocus, frameAvailable, connected }: { session: Session | null; events: AgentEvent[]; focusedTarget: string | null; onFocus: (id: string) => void; frameAvailable: boolean; connected: boolean }) {
  if (!session?.plan) {
    const state = connected ? session?.state ?? 'idle' : 'offline';
    const [title, note] = EMPTY_ROUTE[state] ?? ['Nothing to approve yet.', 'Write a goal and choose a window. I will read it, propose the steps and wait for your yes.'];
    return <div className="empty-route">
      <PikoStage state={state} />
      <h2>{title}</h2>
      <p>{(state === 'failed' && session?.error) || note}</p>
    </div>;
  }
  return <>
    <h2>{session.plan.objective}</h2>
    <p className="route-why">{session.plan.explanation}</p>
    <ol className="route-steps" aria-label="What I will do, step by step">
      {session.plan.actions.map((action, index) => <TraceCard key={`${index}-${action.kind}`} item={action} index={index} session={session} events={events} focused={focusedTarget !== null && focusedTarget === action.automation_id} onFocus={onFocus} frameAvailable={frameAvailable} />)}
    </ol>
    <p className="route-end">{session.state === 'completed' ? 'Every result has been checked.' : 'I check every step before the next one.'}</p>
  </>;
}

function EventRail({ events, session, frame, busy, capture, focusedTarget }: { events: AgentEvent[]; session: Session | null; frame: Observation | null; busy: boolean; capture: () => void; focusedTarget: string | null }) {
  const candidate = frame?.elements.find(element => element.automation_id === focusedTarget);
  const rect = candidate?.bounds;
  const area = frame?.capture_bounds;
  const overlay = rect && area && area[2] > 0 && area[3] > 0 ? {
    left: `${Math.max(0, Math.min(100, (rect[0] - area[0]) / area[2] * 100))}%`,
    top: `${Math.max(0, Math.min(100, (rect[1] - area[1]) / area[3] * 100))}%`,
    width: `${Math.max(0, Math.min(100, (rect[2] - area[0]) / area[2] * 100) - Math.max(0, Math.min(100, (rect[0] - area[0]) / area[2] * 100)))}%`,
    height: `${Math.max(0, Math.min(100, (rect[3] - area[1]) / area[3] * 100) - Math.max(0, Math.min(100, (rect[1] - area[1]) / area[3] * 100)))}%`,
  } : null;
  const rows = events.flatMap((event, index) => {
    const words = eventWords(event);
    return words ? [{ event, index, words }] : [];
  }).reverse().slice(0, 9);
  return <aside className="evidence">
    <section>
      <h2>What I saw</h2>
      {frame ? <>
        <div className="capture-stage"><img className="capture-image" src={`data:image/png;base64,${frame.image_base64}`} alt={`Picture of ${frame.window_title}`} />{focusedTarget && overlay && <div className="capture-focus" style={overlay} ><span>{controlName(focusedTarget, candidate?.name)}</span></div>}</div>
        {focusedTarget && !overlay && <p className="note">Windows does not say where this is.</p>}
        <p className="capture-caption"><span>{frame.window_title || frame.executable}</span><time>{timeString(frame.timestamp)}</time></p>
      </> : <p className="capture-empty">No picture taken. I take one only when you ask.</p>}
      <button className="quiet-button" type="button" onClick={capture} disabled={!session || busy}><Mark name="camera" />{frame ? 'Take another picture' : 'Take one picture'}</button>
    </section>
    <section>
      <h2>What happened</h2>
      {rows.length ? <ol className="ledger" aria-live="polite">{rows.map(({ event, index, words }) => <li className={event.payload.verified === false || event.type === 'action.failed' || event.type === 'session.failed' ? 'ledger--error' : undefined} key={index}>
        <strong>{words}</strong><time>{timeString(event.timestamp)}</time>
      </li>)}</ol> : <p className="note" aria-live="polite">Nothing yet. Every step I take is written here.</p>}
    </section>
  </aside>;
}

function RedButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  return <button type="button" className="kill-switch" onClick={onClick} disabled={disabled} title="Release inputs and stop every session"><span className="kill-cap" aria-hidden="true" />Emergency stop</button>;
}

type PickerPurpose = 'work' | 'coach' | 'teach' | 'skill';

export default function App() {
  const [draftToken, setDraftToken] = useState('');
  const [token, setToken] = useState('');
  const [backendPort, setBackendPort] = useState(8765);
  const client = useMemo(() => token ? new PikoClient(token, `http://127.0.0.1:${backendPort}`) : null, [token, backendPort]);
  const [connected, setConnected] = useState(false);
  const [starting, setStarting] = useState(isTauri);
  const [slowStart, setSlowStart] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lens, setLens] = useState<Lens>('work');
  const [objective, setObjective] = useState('');
  const [applicationWindows, setApplicationWindows] = useState<ApplicationWindow[]>([]);
  const [installedApplications, setInstalledApplications] = useState<InstalledApplication[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<ApplicationWindow | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPurpose, setPickerPurpose] = useState<PickerPurpose>('work');
  const [pickerFetching, setPickerFetching] = useState(false);
  const [pickingWindow, setPickingWindow] = useState(false);
  const [adaptive, setAdaptive] = useState(false);
  const [readableRoute, setReadableRoute] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const reviewKey = session?.state === 'waiting_for_user' ? `${session.id}:${session.route_revision ?? 0}` : null;
  // A new route must be on the screen for a moment before its button works, so that a
  // click meant for something else can never approve steps nobody has read.
  useEffect(() => {
    if (!reviewKey) return;
    const timer = window.setTimeout(() => setReadableRoute(reviewKey), 700);
    return () => window.clearTimeout(timer);
  }, [reviewKey]);
  const readable = reviewKey !== null && readableRoute === reviewKey;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [frame, setFrame] = useState<Observation | null>(null);
  const [focusedTarget, setFocusedTarget] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [modelSelection, setModelSelection] = useState<{ reasoning: string | null; vision: string | null }>({ reasoning: null, vision: null });
  const [modelError, setModelError] = useState('');
  const [setupState, setSetupState] = useState<Awaited<ReturnType<PikoClient['setup']>> | null>(null);
  const [setupReasoning, setSetupReasoning] = useState('');
  const [setupVision, setSetupVision] = useState('');
  const [setupConsent, setSetupConsent] = useState(false);
  const [chosenReasoning, setChosenReasoning] = useState('');
  const [chosenVision, setChosenVision] = useState('');
  const [skills, setSkills] = useState<Skill[]>([]);
  const [pendingSkill, setPendingSkill] = useState<Skill | null>(null);
  const [skillParameterValues, setSkillParameterValues] = useState<Record<string, string>>({});
  const [coachTarget, setCoachTarget] = useState<ApplicationWindow | null>(null);
  const [coachConsent, setCoachConsent] = useState(false);
  const [coachOverlay, setCoachOverlay] = useState(false);
  const [coachState, setCoachState] = useState<Awaited<ReturnType<PikoClient['coachStatus']>> | null>(null);
  const [teachTarget, setTeachTarget] = useState<ApplicationWindow | null>(null);
  const [teachConsent, setTeachConsent] = useState(false);
  const [teachSeconds, setTeachSeconds] = useState(30);
  const [recording, setRecording] = useState(false);
  const previousTeachRecording = useRef(false);
  const setupPrompted = useRef(false);
  const modelsKnown = useRef('');
  const [demonstration, setDemonstration] = useState<Demonstration | null>(null);
  const [teachAnalysis, setTeachAnalysis] = useState<TeachAnalysis | null>(null);
  const [teachPlanJson, setTeachPlanJson] = useState('');
  const [teachCorrectionConfirmed, setTeachCorrectionConfirmed] = useState(false);
  const [teachSlug, setTeachSlug] = useState('');
  const [teachDescription, setTeachDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [skillDescription, setSkillDescription] = useState('');

  const attempt = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label); setError(''); setNotice('');
    try { await fn(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(null); }
  }, []);

  // Installed Windows builds get an ephemeral token directly from the Rust host.
  // No environment variable or control token is persisted in the frontend.
  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void (async () => {
      try {
        const config = await tauriInvoke<{ token: string; port: number } | null>('backend_config');
        if (!config) { // development mode: continue supporting manual local startup
          if (!cancelled) setStarting(false);
          return;
        }
        const next = new PikoClient(config.token, `http://127.0.0.1:${config.port}`);
        for (let attemptNo = 0; attemptNo < 270 && !cancelled; attemptNo++) {
          try {
            const status = await next.health();
            if (cancelled) return;
            setHealth(status); setBackendPort(config.port); setToken(config.token); setConnected(true);
            return;
          } catch {
            // The first start unpacks the engine, and an antivirus reads all of it.
            if (attemptNo === 18 && !cancelled) setSlowStart(true);
            await new Promise<void>(resolve => window.setTimeout(resolve, 450));
          }
        }
        if (!cancelled) { setStarting(false); setError('Piko’s engine did not start. Close Piko and open it again. If this keeps happening, see whether your antivirus is blocking piko-agent.exe.'); }
      } catch (e) {
        if (!cancelled) { setStarting(false); setError(e instanceof Error ? e.message : String(e)); }
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const connect = (event: FormEvent) => {
    event.preventDefault();
    const candidate = draftToken.trim();
    if (candidate.length < 24) { setError('Paste the one-time token printed by piko serve.'); return; }
    void attempt('connect', async () => {
      const next = new PikoClient(candidate);
      const status = await next.health();
      setHealth(status); setToken(candidate); setDraftToken(''); setConnected(true);
    });
  };

  const refresh = useCallback(async () => {
    if (!client) return;
    try {
      const [status, history, teach] = await Promise.all([client.health(), client.sessions(), client.teachStatus()]);
      if (previousTeachRecording.current && !teach.recording) {
        // A permission revoke, a window switch or a duration timeout can
        // stop Teach without the user clicking the Stop button. Recover its
        // completed manifest instead of leaving the review editor empty.
        void client.latestTeach().then(result => {
          setDemonstration(result);
          if (result.stopped_reason) {
            setNotice(recordingEnd(result.stopped_reason));
          }
        }).catch(() => {});
        setTeachConsent(false);
      }
      previousTeachRecording.current = teach.recording;
      setConnected(true); setHealth(status); setSessions(history); setRecording(teach.recording);
      setSession(current => current ? history.find(s => s.id === current.id) ?? current : history[0] ?? null);
    } catch { setConnected(false); }
  }, [client]);

  useEffect(() => {
    if (!client) return;
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 2000);
    return () => window.clearInterval(timer);
  }, [client, refresh]);

  useEffect(() => {
    if (!client || !session?.id || !connected) return;
    setEvents([]);
    let alive = true;
    const load = async () => {
      try { const latest = await client.events(session.id); if (alive) setEvents(latest); }
      catch { if (alive) setEvents([]); }
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 2200);
    return () => { alive = false; window.clearInterval(timer); };
  }, [client, connected, session?.id]);

  useEffect(() => {
    if (!client || !connected) return;
    let active = true;
    void client.models().then(result => { if (active) { setModels(result.installed); setModelSelection({ reasoning: result.reasoning, vision: result.vision }); setChosenReasoning(result.reasoning ?? ''); setChosenVision(result.vision ?? ''); setModelError(''); } })
      .catch((e: unknown) => { if (active) setModelError(e instanceof Error ? e.message : String(e)); });
    void client.skills().then(result => { if (active) setSkills(result); }).catch(() => {});
    void client.latestTeach().then(result => { if (active) setDemonstration(result); }).catch(() => {});
    return () => { active = false; };
  }, [client, connected]);

  useEffect(() => {
    if (!client || !connected) return;
    let active = true;
    const check = () => { void client.coachStatus().then(result => { if (active) setCoachState(result); }).catch(() => {}); };
    check();
    const timer = window.setInterval(check, 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [client, connected]);

  const discoverCoachWindow = () => openApplicationPicker('coach');

  const beginCoaching = () => {
    if (!client || !coachConsent || !coachTarget) return;
    void attempt('coach-start', async () => {
      const candidates = await client.windowCatalog();
      const selected = candidates.find(w => w.window_handle === coachTarget.window_handle &&
        w.process_id === coachTarget.process_id &&
        w.process_started_at === coachTarget.process_started_at &&
        w.executable === coachTarget.executable);
      if (!selected) {
        setCoachTarget(null); setCoachConsent(false);
        throw new Error('The chosen window is no longer available. Choose it again.');
      }
      setCoachState(await client.startCoach(selected.executable, selected.window_handle) as Awaited<ReturnType<PikoClient['coachStatus']>>);
      setNotice('I am watching. Bring the game to the front.');
    });
  };

  const endCoaching = () => {
    if (!client) return;
    void attempt('coach-stop', async () => {
      setCoachState(await client.stopCoach() as Awaited<ReturnType<PikoClient['coachStatus']>>);
      if (coachOverlay && isTauri()) await tauriInvoke('set_coach_overlay', { enabled: false });
      setCoachOverlay(false);
      setNotice('I have stopped watching. I kept no pictures.');
    });
  };

  const toggleCoachOverlay = () => {
    if (!isTauri()) { setError('The small window needs the installed Piko app.'); return; }
    void attempt('coach-overlay', async () => {
      await tauriInvoke('set_coach_overlay', { enabled: !coachOverlay });
      setCoachOverlay(!coachOverlay);
    });
  };

  const refreshApplicationWindows = useCallback(async () => {
    if (!client) return;
    setPickerFetching(true);
    try { setApplicationWindows(await client.windowCatalog()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setPickerFetching(false); }
  }, [client]);

  useEffect(() => {
    if (connected) void refreshApplicationWindows();
  }, [connected, refreshApplicationWindows]);

  const closePicker = useCallback(() => setPickerOpen(false), []);

  const openApplicationPicker = (purpose: PickerPurpose = 'work') => {
    if (!client || !connected) return;
    setPickerPurpose(purpose);
    setPickerOpen(true);
    void refreshApplicationWindows();
    void client.installedApplications().then(setInstalledApplications).catch(() => setInstalledApplications([]));
  };

  const chooseApplicationWindow = (target: ApplicationWindow) => {
    if (pickerPurpose === 'coach') {
      setCoachTarget(target);
      setCoachConsent(false);
    } else if (pickerPurpose === 'teach') {
      setTeachTarget(target);
      setTeachConsent(false);
    } else if (pickerPurpose === 'skill') {
      setPickerOpen(false);
      if (pendingSkill) openSkillOn(pendingSkill, target);
      return;
    } else {
      setSelectedTarget(target);
    }
    setPickerOpen(false);
    setNotice(`Window chosen: ${target.display_name}, ${target.title}`);
  };

  const launchApplication = (id: string) => {
    if (!client) return;
    void attempt('launch-app', async () => {
      const result = await client.launchInstalledApp(id);
      setNotice(`${result.name} is starting. Choose its window from the list when it appears.`);
      await refreshApplicationWindows();
    });
  };

  const startWindowPicking = () => {
    if (!client) return;
    void attempt('pick-window', async () => {
      await client.startWindowPick();
      setPickerOpen(false);
      setPickingWindow(true);
    });
  };

  const cancelWindowPicking = () => {
    if (!client) return;
    void client.cancelWindowPick().finally(() => setPickingWindow(false));
  };

  useEffect(() => {
    if (!client || !pickingWindow) return;
    let active = true;
    const check = () => {
      void client.windowPickStatus().then(state => {
        if (!active) return;
        if (state.status === 'selected' && state.window) {
          chooseApplicationWindow(state.window);
          setApplicationWindows(windows => {
            const other = windows.filter(w => w.window_handle !== state.window?.window_handle);
            return state.window ? [state.window, ...other] : windows;
          });
          setPickingWindow(false);
        } else if (state.status === 'expired' || state.status === 'cancelled') {
          setPickingWindow(false);
          setNotice('No window was chosen. You can open the list again whenever you want.');
        }
      }).catch(() => { if (active) setPickingWindow(false); });
    };
    const interval = window.setInterval(check, 420);
    return () => { active = false; window.clearInterval(interval); };
  }, [client, pickingWindow]);

  useEffect(() => {
    if (!client || !connected) return;
    let active = true;
    const check = async () => {
      try {
        const state = await client.setup();
        if (!active) return;
        if (!setupPrompted.current && !state.ollama_installed && state.stage === 'idle') {
          setupPrompted.current = true;
          setLens('system');
        }
        setSetupState(() => {
          // Ollama may start, or finish a download, long after this window opened.
          const known = `${state.stage}:${state.ollama_running}`;
          if (modelsKnown.current !== known && (state.stage === 'ready' || state.ollama_running)) {
            modelsKnown.current = known;
            void client.models().then(result => {
              if (active) {
                setModels(result.installed);
                setModelSelection({ reasoning: result.reasoning, vision: result.vision });
                setChosenReasoning(old => old || result.reasoning || '');
                setChosenVision(old => old || result.vision || '');
                setModelError('');
              }
            }).catch(() => {});
          }
          return state;
        });
        setSetupReasoning(old => old || state.hardware.reasoning_model);
        setSetupVision(old => old || state.hardware.vision_model || 'none');
      } catch { /* setup status never blocks the main Workfield */ }
    };
    void check();
    const timer = window.setInterval(() => { void check(); }, 2600);
    return () => { active = false; window.clearInterval(timer); };
  }, [client, connected]);

  const installLocalAI = () => {
    if (!client || !setupConsent || !setupReasoning) return;
    void attempt('setup-local-ai', async () => {
      setSetupState(await client.installLocalAI(setupReasoning,
        setupVision === 'none' ? null : setupVision));
      setNotice('The download has started. You can leave this page open and do something else.');
      setSetupConsent(false);
    });
  };

  const suggestedExecutables = useMemo(
    () => suggestedApps(objective, applicationWindows), [objective, applicationWindows],
  );
  const suggestedWindow = useMemo(() => {
    const candidates = applicationWindows.filter(w => suggestedExecutables.includes(w.executable));
    return candidates.length === 1 ? candidates[0] : null;
  }, [applicationWindows, suggestedExecutables]);
  // Matching an explicit app name does not authorize actions; the user still consents.
  const target = selectedTarget ?? suggestedWindow;

  const startRoute = (event: FormEvent) => {
    event.preventDefault();
    if (!client || !objective.trim() || !target) return;
    if (!modelSelection.reasoning) {
      setLens('system');
      setNotice('I need a local model before I can write a route. Choose one here.');
      return;
    }
    void attempt('plan', async () => {
      setFrame(null); setFocusedTarget(null); setEvents([]);
      const latest = await client.windowCatalog();
      setApplicationWindows(latest);
      const verified = latest.find(w => w.window_handle === target.window_handle &&
        w.process_id === target.process_id &&
        w.process_started_at === target.process_started_at &&
        w.executable === target.executable);
      if (!verified) {
        setSelectedTarget(null);
        throw new Error('The chosen window has changed or was closed. Choose it again.');
      }
      const created = await client.createSession(objective.trim(), verified.executable, verified, adaptive);
      setSession(created);
      await client.grant(created.app_executable, 'limited', created.id);
      try {
        setSession(await client.plan(created.id));
      } catch (reason) {
        const now = await client.session(created.id);
        setSession(now);
        // The route page already says why. A second banner would say it twice.
        if (now.state !== 'failed' && now.state !== 'cancelled') throw reason;
      }
      await refresh();
    });
  };

  const invoke = (label: string, task: () => Promise<unknown>, message?: string) => {
    void attempt(label, async () => {
      await task();
      if (message) setNotice(message);
      await refresh();
      if (session && client) setSession(await client.session(session.id));
    });
  };

  const capture = () => {
    if (!client || !session) return;
    void attempt('capture', async () => { setFrame(await client.observe(session.id)); });
  };

  /** Piko is in front when you press its buttons. The chosen window has to come forward. */
  const bringForward = async (chosen: { window_handle: number; process_id: number }) => {
    if (isTauri()) await tauriInvoke('focus_selected_window', { windowHandle: chosen.window_handle, processId: chosen.process_id });
  };

  const createDemo = (event: FormEvent) => {
    event.preventDefault();
    if (!client || !teachConsent || !teachTarget) return;
    void attempt('teach-start', async () => {
      await client.grant(teachTarget.executable, 'observe', 'teach');
      await bringForward(teachTarget);
      const result = await client.startTeach(teachTarget, teachSeconds);
      previousTeachRecording.current = result.recording;
      setRecording(result.recording); setDemonstration(null); setTeachAnalysis(null);
      setNotice('I am watching. Come back here when you have finished: I stop as soon as you leave that window.');
    });
  };

  const stopDemo = () => {
    if (!client) return;
    void attempt('teach-stop', async () => {
      setDemonstration(await client.stopTeach());
      previousTeachRecording.current = false;
      setRecording(false);
      setTeachConsent(false);
    });
  };

  const analyzeDemonstration = () => {
    if (!client || !demonstration) return;
    void attempt('teach-analysis', async () => {
      const analysis = await client.analyzeTeach(demonstration.id);
      setTeachAnalysis(analysis);
      setTeachCorrectionConfirmed(false);
      const actions = analysis.steps.filter(step => step.automation_id).map(step => ({
        kind: 'ui.click',
        automation_id: step.automation_id,
        text: null,
        keys: [],
        timeout_seconds: 5,
        expected: { automation_id: '@window', property: 'changed', value: null },
      }));
      setTeachPlanJson(JSON.stringify({
        objective: 'What I was shown',
        explanation: 'Steps taken from what I was shown',
        actions,
      }, null, 2));
    });
  };

  const saveCorrectedDemonstration = (event: FormEvent) => {
    event.preventDefault();
    if (!client || !demonstration || !teachAnalysis || !teachCorrectionConfirmed) return;
    void attempt('teach-correction', async () => {
      const plan = { ...(JSON.parse(teachPlanJson) as Plan), objective: teachDescription };
      await client.saveTeachDraft(
        demonstration.id, teachSlug, teachDescription, plan, teachCorrectionConfirmed);
      setSkills(await client.skills());
      setNotice('Saved in the Library as a draft. Try it there.');
    });
  };

  const storeDraft = (event: FormEvent) => {
    event.preventDefault();
    if (!client || !session?.plan) return;
    void attempt('skill', async () => {
      await client.saveSkill(session.id, slug.trim(), skillDescription.trim());
      setSkills(await client.skills()); setNotice('Saved in the Library as a draft.');
    });
  };

  const importSkillArchive = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!client || !file) return;
    void attempt('skill-import', async () => {
      if (file.size > 1_000_000) throw new Error('This file is larger than 1 MB, so it is not a Skill.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('I cannot read this file.'));
        reader.readAsDataURL(file);
      });
      const encoded = dataUrl.split(',', 2)[1];
      if (!encoded) throw new Error('This file is not a Skill.');
      await client.importSkill(encoded);
      setSkills(await client.skills());
      setNotice('Added to the Library as a draft.');
    });
  };

  const exportSkillArchive = (name: string) => {
    if (!client) return;
    void attempt('skill-export', async () => {
      const blob = await client.exportSkill(name);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${name}.piko-skill.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
  };

  const rollbackSkillDraft = (name: string) => {
    if (!client) return;
    void attempt('skill-rollback', async () => {
      const available = await client.skillRevisions(name);
      const last = available.revisions.at(-1);
      if (!last) throw new Error('There is no earlier version.');
      if (!window.confirm(`Go back to version ${last} of ${name}?`)) return;
      await client.rollbackSkill(name, last);
      setSkills(await client.skills());
      setNotice('The earlier version is back.');
    });
  };

  const openSkillOn = (item: Skill, chosen: ApplicationWindow) => {
    if (!client) return;
    void attempt('skill-review', async () => {
      if (chosen.executable !== item.executable) {
        throw new Error(`“${item.name}” was made for ${item.executable}. Choose one of its windows.`);
      }
      const parameters = Object.fromEntries((item.parameters ?? []).map(key =>
        [key, skillParameterValues[`${item.name}:${key}`] ?? '']));
      const prepared = await client.reviewSkill(item.name, parameters, chosen);
      await refresh();
      setSession(prepared); setFrame(null); setPendingSkill(null); setLens('work');
    });
  };

  /** Use the only open window of the right program, or ask which one. */
  const reviewSavedSkill = (item: Skill) => {
    if (!client) return;
    void client.windowCatalog().then(windows => {
      setApplicationWindows(windows);
      const matching = windows.filter(candidate => candidate.executable === item.executable);
      if (matching.length === 1) { openSkillOn(item, matching[0]); return; }
      setPendingSkill(item);
      setNotice(matching.length ? '' : `Open ${item.executable} first, then choose its window.`);
      openApplicationPicker('skill');
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  };

  const approve = () => {
    if (!client || !session) return;
    invoke('execute', async () => {
      if (session.allow_activate && session.target_window_handle && session.target_process_id) {
        await bringForward({ window_handle: session.target_window_handle, process_id: session.target_process_id });
      }
      await client.execute(session.id, session.route_revision ?? 0);
    });
  };

  // The chosen window covers this one while Piko works. The taskbar says when to look here.
  const lastState = useRef<AgentState | null>(null);
  useEffect(() => {
    const before = lastState.current;
    lastState.current = session?.state ?? null;
    if (isTauri() && session && before && before !== session.state && !['idle', 'cancelled'].includes(before)
        && ['waiting_for_user', 'completed', 'failed'].includes(session.state) && !document.hasFocus()) {
      void tauriInvoke('ask_attention').catch(() => {});
    }
  }, [session]);

  const active = session && ['executing', 'verifying'].includes(session.state);
  const recentSessions = [...sessions].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5);
  const thinking = !!session && ['observing', 'analyzing', 'planning'].includes(session.state);
  const adapting = thinking && !!session.plan;
  const isBlockedByWork = !!active || !!busy || !!adapting;
  const shownState = connected ? session?.state ?? 'idle' : 'offline';
  const page = LENSES.find(item => item.id === lens) ?? LENSES[0];
  // one Piko at a time: when it stands on the stage, the heading only says how it is
  const onStage = (lens === 'work' && !session?.plan) || lens === 'teach' || lens === 'coach' || (lens === 'skills' && !skills.length);
  const cancelled = session?.verified_total ? 'Cancelled. I will do nothing more.' : 'Rejected. I touched nothing.';

  if (!token) return <main className="welcome">
    <div className="welcome-words">
      <img className="wordmark" src={wordmark} alt="Piko" />
      <h1>Hello, I’m Piko.</h1>
      {starting ? <p role="status">{slowStart ? 'Still waking up. The first time can take a minute or two.' : 'Waking up. This takes a few seconds.'}</p> : <>
        <p>Piko works in the one window you choose, and asks before it touches anything.</p>
        <form onSubmit={connect}>
          <label htmlFor="control-token">Token printed by <code>piko serve</code></label>
          <div className="token-row">
            <input id="control-token" autoComplete="off" type="password" value={draftToken} onChange={e => setDraftToken(e.target.value)} required />
            <button className="primary-button" type="submit" disabled={busy !== null}>Connect</button>
          </div>
          <p className="note">The token stays in memory. Nothing is sent to a cloud service.</p>
        </form>
      </>}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </div>
  </main>;

  if (coachOverlay) return <div className="coach-float">
    <div className="coach-float-heading"><img className="wordmark" src={wordmark} alt="Piko" /><span>{coachState?.stage || 'Connecting'}, {coachState?.frames || 0} pictures</span></div>
    <p className="coach-float-advice">{coachState?.advice || 'Bring the game you approved to the front and I will start.'}</p>
    {coachState?.error && <p className="inline-error">{coachState.error}</p>}
    <div className="buttons"><button type="button" className="quiet-button" onClick={toggleCoachOverlay}>Expand</button><button type="button" className="quiet-button" onClick={endCoaching}>Stop coaching</button></div>
    <p className="note">Pictures stay on your computer. Keep the game in front.</p>
  </div>;

  return <div className="app-shell">
    <header className="masthead">
      <img className="wordmark" src={wordmark} alt="Piko" />
      <nav className="lens-tabs" aria-label="Work modes">{LENSES.map(item => <button type="button" key={item.id} aria-current={lens === item.id ? 'page' : undefined} onClick={() => setLens(item.id)}>{item.title}</button>)}</nav>
      <RedButton onClick={() => client && invoke('emergency', () => client.emergencyStop(), 'Everything is stopped.')} disabled={!client || !connected} />
    </header>

    <div className="desk">
      <section className="page-heading">
        <div><h1>{page.says}</h1><p>{page.note}</p></div>
        <div className="mood" role="status"><span>{stateText[shownState]}</span>{!onStage && <PikoGlyph state={shownState} />}</div>
      </section>

      {error && <div className="banner banner--error" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError('')}><Mark name="close" size={16} /></button></div>}
      {notice && <div className="banner" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss notice" onClick={() => setNotice('')}><Mark name="close" size={16} /></button></div>}
      {connected && setupState && !setupState.running && setupState.stage !== 'ready' && !modelSelection.reasoning && <div className="banner" role="status"><span>I have no local model yet, so I cannot write routes. I can choose one for this computer and install it.</span><button type="button" className="link-button" onClick={() => setLens('system')}>Get a model</button></div>}
      {!connected && <div className="banner banner--error" role="alert"><span>My engine does not answer. I can do nothing until it is back.</span><button type="button" className="link-button" onClick={() => void refresh()}>Try again</button></div>}

      {lens === 'work' && <>
        <div className="workspace">
          <section className="intent">
            <form onSubmit={startRoute}>
              <label htmlFor="objective">Goal</label>
              <textarea id="objective" rows={4} maxLength={500} value={objective} onChange={e => setObjective(e.target.value)} placeholder="For example: write “Buy milk” in Notepad." disabled={isBlockedByWork} required />
              <label htmlFor="choose-application">Window</label>
              <button type="button" id="choose-application" className="target-button" onClick={() => openApplicationPicker('work')} disabled={isBlockedByWork}>
                <span><strong>{target ? target.display_name : 'Choose a window'}</strong>
                  <small>{target ? target.title : 'Pick it from the ones that are open'}</small></span>
                <span className="target-action" aria-hidden="true">{target ? 'Change' : 'Browse'}</span>
              </button>
              {!selectedTarget && suggestedExecutables.length === 1 && applicationWindows.filter(w => w.executable === suggestedExecutables[0]).length > 1 &&
                <p className="note">{applicationWindows.find(w => w.executable === suggestedExecutables[0])?.display_name} has more than one window open. Choose the right one.</p>}
              {!selectedTarget && suggestedWindow && <p className="note">I guessed it from your goal. You can change it.</p>}
              <button className={session?.state === 'waiting_for_user' ? 'quiet-button' : 'primary-button'} type="submit" disabled={!objective.trim() || !target || isBlockedByWork || !connected}>{busy === 'plan' ? 'Writing the route…' : 'Propose a route'}</button>
              <p className="note">I read only this window, and I touch nothing until you approve.</p>
              <details><summary>Options</summary>
                <label className="consent"><input type="checkbox" checked={adaptive} onChange={e => setAdaptive(e.target.checked)} disabled={isBlockedByWork} /><span>One step at a time. I look again after every step and ask you again. Slower, for windows that change a lot.</span></label>
              </details>
            </form>
            <section className="recent">
              <h2>Recent work</h2>
              {recentSessions.length ? recentSessions.map(item => <button className="recent-session" aria-pressed={session?.id === item.id} type="button" key={item.id} onClick={() => { setSession(item); setFrame(null); setFocusedTarget(null); setEvents([]); }}><strong>{item.objective}</strong><small>{item.app_executable}. {stateText[item.state]}</small></button>) : <p className="note">Nothing yet.</p>}
            </section>
          </section>

          <section className={`route${session?.plan ? ' route--paper' : ''}`} aria-label="The route">
            {session?.plan && <p className="route-count">{session.next_action} of {session.plan.actions.length} checked</p>}
            <RouteView session={session} events={events} focusedTarget={focusedTarget} onFocus={setFocusedTarget} frameAvailable={frame !== null} connected={connected} />
            <div className="route-actions">
              {session?.plan && !!session.verified_total && session.state !== 'completed' && <p className="note">{session.verified_total} {session.verified_total === 1 ? 'step' : 'steps'} done and checked so far.</p>}
              {session?.route_continues && session.state === 'waiting_for_user' && <p className="note">This is the first part. Then I look at the window again and show you the rest.</p>}
              {thinking && <button type="button" className="quiet-button" onClick={() => client && void client.stop(session.id).then(refresh).catch(() => {})}>Cancel</button>}
              {session?.state === 'waiting_for_user' && <div className="buttons">
                <button className="primary-button" type="button" disabled={!readable || !!busy || !connected} onClick={approve}>Approve and run</button>
                <button className="quiet-button" type="button" disabled={!!busy || !connected} onClick={() => client && invoke('stop', () => client.stop(session.id), cancelled)}>Reject</button>
              </div>}
              {active && <div className="buttons"><button type="button" className="quiet-button" disabled={!!busy} onClick={() => client && invoke('pause', () => client.pause(session.id), 'I will pause after this step.')}><Mark name="pause" /> Pause after this step</button><button type="button" className="quiet-button" disabled={!!busy} onClick={() => client && invoke('stop', () => client.stop(session.id))}><Mark name="stop" /> Stop</button></div>}
              {session?.state === 'paused' && <div className="buttons"><button type="button" className="primary-button" disabled={!!busy} onClick={() => client && invoke('resume', () => client.resume(session.id))}><Mark name="play" /> Go on</button><button type="button" className="quiet-button" disabled={!!busy} onClick={() => client && invoke('stop', () => client.stop(session.id))}><Mark name="stop" /> Cancel</button></div>}
              {session?.state === 'failed' && session.plan && <p className="inline-error">{session.error || 'Something was not as I expected, so I stopped.'}</p>}
              {session?.state === 'waiting_for_user' && <p className="note">When you approve, that window comes to the front and I do these steps, nothing else.</p>}
            </div>
          </section>
          <EventRail events={events} session={session} frame={frame} busy={!!busy || !connected} capture={capture} focusedTarget={focusedTarget} />
        </div>
        {session?.plan && session.state === 'completed' && !session.adaptive && (session.route_revision ?? 0) <= 1 && !session.route_continues && <section className="keep">
          <div><h2>Keep this route</h2><p className="note">I put it in the Library, so next time you do not have to explain it.</p></div>
          <form onSubmit={storeDraft}>
            <input aria-label="Name" title="Small letters, numbers and hyphens" placeholder="a-short-name" pattern="[a-z0-9][a-z0-9-]{0,63}" value={slug} onChange={e => setSlug(shortName(e.target.value))} required />
            <input aria-label="Description" placeholder="What does it do?" value={skillDescription} onChange={e => setSkillDescription(e.target.value)} required />
            <button type="submit" className="quiet-button" disabled={!!busy || !connected}>Keep it</button>
          </form>
        </section>}
      </>}

      {lens === 'teach' && <div className="teach">
        <form className="teach-form" onSubmit={createDemo}>
          <label htmlFor="teach-app">Window</label>
          <button id="teach-app" type="button" className="target-button" onClick={() => openApplicationPicker('teach')} disabled={recording || !!busy}>
            <span><strong>{teachTarget?.display_name || 'Choose a window'}</strong>
              <small>{teachTarget?.title || 'Pick it from the ones that are open'}</small></span>
            <span className="target-action" aria-hidden="true">{teachTarget ? 'Change' : 'Browse'}</span>
          </button>
          <span className="label" id="teach-duration">Stop by itself after</span>
          <div className="durations" role="group" aria-labelledby="teach-duration">{[15, 30, 60, 120].map(seconds => <button key={seconds} type="button" aria-pressed={teachSeconds === seconds} onClick={() => setTeachSeconds(seconds)} disabled={recording || !!busy}>{seconds} s</button>)}</div>
          <label className="consent"><input type="checkbox" checked={teachConsent} onChange={e => setTeachConsent(e.target.checked)} disabled={recording || !!busy} /><span>You may record this window for that time. The pictures stay on this computer.</span></label>
          {recording ? <button className="primary-button" type="button" disabled={!!busy} onClick={stopDemo}><Mark name="stop" /> Stop watching</button> : <button className="primary-button" type="submit" disabled={!teachConsent || !teachTarget || isBlockedByWork || !connected}><Mark name="eye" /> Watch me</button>}
        </form>
        <div className="teach-stage">
          <PikoStage state={connected ? recording ? 'observing' : 'idle' : 'offline'} />
          <p className={`recording${recording ? ' recording--on' : ''}`} role="status">{recording ? 'I am recording that window' : 'Not recording'}</p>
          <p className="note">I keep pictures of the window and where you click. I never keep what you type, so you add the texts yourself afterwards.</p>
        </div>
        {demonstration && <section className="teach-result">
          <h2>Last recording: {demonstration.frames} {demonstration.frames === 1 ? 'picture' : 'pictures'}</h2>
          {demonstration.stopped_reason && <p className="note">{recordingEnd(demonstration.stopped_reason)}</p>}
          <div className="buttons">
            <button type="button" className="quiet-button" disabled={!!busy || recording} onClick={analyzeDemonstration}>Turn it into steps</button>
            <button type="button" className="quiet-button" disabled={!!busy || recording} onClick={() => client && invoke('delete-demo', async () => { await client.deleteTeach(demonstration.id); setDemonstration(null); setTeachAnalysis(null); }, 'The recording is deleted.')}><Mark name="trash" /> Delete</button>
          </div>
        </section>}
        {teachAnalysis && <section className="teach-correction" aria-label="Correct the steps">
          <h2>Is this what you did?</h2>
          <p className="note">I found {teachAnalysis.steps.length} {teachAnalysis.steps.length === 1 ? 'click' : 'clicks'} and recognized {teachAnalysis.steps.filter(step => step.automation_id).length}. Add what is missing and take out what is wrong.</p>
          <form onSubmit={saveCorrectedDemonstration}>
            <label htmlFor="teach-draft-slug">Name, for example save-note</label>
            <input id="teach-draft-slug" pattern="[a-z0-9][a-z0-9-]{0,63}" value={teachSlug} onChange={e => setTeachSlug(shortName(e.target.value))} required />
            <label htmlFor="teach-draft-desc">What does it do?</label>
            <input id="teach-draft-desc" value={teachDescription} onChange={e => setTeachDescription(e.target.value)} required />
            <TeachStepEditor value={teachPlanJson}
              targets={teachAnalysis.observed_targets ?? []}
              onChange={value => { setTeachPlanJson(value); setTeachCorrectionConfirmed(false); }} />
            <details><summary>Edit as JSON</summary>
              <label htmlFor="teach-corrected-plan">For those who know what they are doing</label>
              <textarea id="teach-corrected-plan" className="code-input" rows={10} value={teachPlanJson}
                onChange={e => { setTeachPlanJson(e.target.value); setTeachCorrectionConfirmed(false); }} />
            </details>
            <label className="consent"><input type="checkbox"
              checked={teachCorrectionConfirmed} onChange={e => setTeachCorrectionConfirmed(e.target.checked)} />
              <span>I have read every step and it is right.</span>
            </label>
            <button type="submit" className="primary-button" disabled={!!busy || !connected || teachAnalysis.input_events < 1 || !teachCorrectionConfirmed}>Keep it in the Library</button>
          </form>
        </section>}
      </div>}

      {lens === 'skills' && <section className="library">
        <div className="library-tools">
          <label className="file-button quiet-button" htmlFor="skill-import-zip">Add from a file<input id="skill-import-zip" type="file" accept=".zip" disabled={!!busy || !connected} onChange={importSkillArchive} /></label>
          <button type="button" className="quiet-button" onClick={() => client && invoke('skills', async () => { setSkills(await client.skills()); })} disabled={!!busy || !connected}><Mark name="refresh" /> Reload</button>
        </div>
        {skills.length ? <>
          <ul className="skills">{skills.map(item => <li key={item.name}>
            <div><h2>{item.name}</h2><p>{item.description}</p><p className="note">{item.executable}, {item.actions} {item.actions === 1 ? 'step' : 'steps'}. {item.status === 'draft' ? 'Draft' : 'Verified'}, version {item.version}.</p></div>
            {!!item.parameters?.length && <div className="skill-params" role="group" aria-label="What to fill in">{item.parameters.map(parameter => <label key={parameter} htmlFor={`skill-param-${item.name}-${parameter}`}><code>{parameter}</code><input id={`skill-param-${item.name}-${parameter}`} type="text" autoComplete="off" maxLength={1000} value={skillParameterValues[`${item.name}:${parameter}`] ?? ''} onChange={e => setSkillParameterValues(previous => ({ ...previous, [`${item.name}:${parameter}`]: e.target.value }))} disabled={!!busy || !connected} /></label>)}</div>}
            <div className="buttons">
              <button type="button" className="quiet-button" disabled={!!busy || !connected || (item.parameters ?? []).some(parameter => !(skillParameterValues[`${item.name}:${parameter}`] ?? ''))} onClick={() => reviewSavedSkill(item)}>Use it</button>
              <button type="button" className="link-button" disabled={!!busy || !connected} onClick={() => exportSkillArchive(item.name)}>Save as a file</button>
              <button type="button" className="link-button" disabled={!!busy || !connected || item.status !== 'draft'} onClick={() => rollbackSkillDraft(item.name)}>Earlier version</button>
              <button type="button" className="link-button" disabled={!!busy || !connected} onClick={() => client && invoke('skill-history', async () => {
                const history = await client.skillHistory(item.name);
                setNotice(`${item.name}: used ${history.length} times, ${history.filter(x => x.completed).length} to the end.`);
              })}>History</button>
            </div>
          </li>)}</ul>
        </> : <div className="library-empty">
          <PikoStage state={connected ? 'idle' : 'offline'} />
          <h2>Nothing here yet.</h2>
          <p>Save a route you have reviewed, or show me how you do something.</p>
          <button type="button" className="quiet-button" onClick={() => setLens('work')}>Go to Workfield</button>
        </div>}
      </section>}

      {lens === 'coach' && <section className="coach">
        <div className="coach-form">
          <label htmlFor="choose-coach-app">Game</label>
          <button id="choose-coach-app" type="button" className="target-button"
            onClick={discoverCoachWindow} disabled={!!coachState?.active || !!busy}>
            <span><strong>{coachTarget?.display_name || 'Choose a game or a window'}</strong>
              <small>{coachTarget?.title || 'Pick it from the ones that are open'}</small></span>
            <span className="target-action" aria-hidden="true">{coachTarget ? 'Change' : 'Browse'}</span>
          </button>
          <label className="consent"><input type="checkbox" checked={coachConsent}
            onChange={e => setCoachConsent(e.target.checked)} disabled={!!coachState?.active} />
            <span>You may look at this window for up to 30 minutes. The pictures are read on this
              computer and not kept. I press nothing.</span></label>
          <div className="buttons">
            {coachState?.active ? <>
              <button className="primary-button" type="button" onClick={endCoaching}><Mark name="stop" /> Stop watching</button>
              <button className="quiet-button" type="button" onClick={toggleCoachOverlay}>Keep a small window on top</button>
            </> : <button className="primary-button" type="button" onClick={beginCoaching}
              disabled={!coachConsent || !coachTarget || !modelSelection.vision || !!busy}>Start watching</button>}
          </div>
          {!modelSelection.vision && <p className="inline-error">Choose or install a local vision model in System first.</p>}
          <p className="note">I look only while the game is in front. If a full-screen game stays black to me, use its borderless or windowed mode.</p>
        </div>
        <div className="coach-advice">
          <PikoStage state={connected ? coachState?.active ? 'observing' : 'idle' : 'offline'} />
          <p className="coach-words">{coachState?.advice || 'My advice will appear here.'}</p>
          <p className="note">{coachState?.stage || 'Not started'}. {coachState?.frames || 0} pictures read{coachState?.observed_at ? `, the last at ${timeString(coachState.observed_at)}` : ''}.</p>
          {coachState?.error && <p className="inline-error">{coachState.error}</p>}
        </div>
      </section>}

      {lens === 'system' && <div className="system">
        <section>
          <h2>Get a model</h2>
          <p className="note">I need a language model to understand what you ask. It runs on this computer, and what you write stays here. This is the one I suggest for your hardware.</p>
          {setupState ? <>
            <dl className="facts">
              <div><dt>Memory and processor</dt><dd>{setupState.hardware.ram_gb} GB, {setupState.hardware.cpu_cores} {setupState.hardware.cpu_cores === 1 ? 'core' : 'cores'}</dd></div>
              <div><dt>GPU memory</dt><dd>{setupState.hardware.gpu_vram_gb === null ? 'Not detected' : `${setupState.hardware.gpu_vram_gb} GB`}</dd></div>
              <div><dt>Free disk</dt><dd>{setupState.hardware.free_disk_gb} GB</dd></div>
            </dl>
            <p className="note">{setupState.hardware.note}</p>
            <label htmlFor="setup-reasoning">Model that writes the routes</label>
            <select id="setup-reasoning" value={setupReasoning} onChange={e => { setSetupReasoning(e.target.value); setSetupConsent(false); }} disabled={setupState.running}><option value="qwen3:4b-instruct">Qwen 3, 4B (2.5 GB)</option><option value="qwen2.5:1.5b">Qwen 2.5, 1.5B (1 GB, for small computers, less reliable)</option><option value="qwen3:8b">Qwen 3, 8B (5.2 GB, needs a strong graphics card)</option><option value="qwen3:4b">Qwen 3, 4B thinking (2.5 GB, slower)</option></select>
            <label htmlFor="setup-vision">Model that looks at pictures, for Coach</label>
            <select id="setup-vision" value={setupVision} onChange={e => { setSetupVision(e.target.value); setSetupConsent(false); }} disabled={setupState.running}><option value="none">None</option><option value="qwen3-vl:2b-instruct">Qwen 3 VL, 2B (1.9 GB)</option></select>
            <label className="consent"><input type="checkbox" checked={setupConsent} onChange={e => setSetupConsent(e.target.checked)} disabled={setupState.running} /><span>Download these models and, if it is missing, install Ollama, the program that runs them. It takes some GB and an internet connection.</span></label>
            <button type="button" className="primary-button" disabled={!setupConsent || setupState.running || !!busy} onClick={installLocalAI}>{setupState.running ? 'Installing…' : 'Install'}</button>
            <p className="note" role="status">{setupState.stage === 'ready' ? 'Ready. You can write a goal now.' : setupState.running ? `${STAGES[setupState.stage] ?? 'Working'}, ${setupState.progress}%. You can keep using this computer.` : modelSelection.reasoning ? `${modelSelection.reasoning} is ready to use.` : `About ${setupState.hardware.estimate_download_gb} GB to download.`}</p>
            {setupState.error && <p className="inline-error" role="alert">{setupState.error}</p>}
          </> : <p className="note">Checking this computer…</p>}
        </section>
        <section>
          <h2>Models in use</h2>
          <dl className="facts">
            <div><dt>Writes the routes</dt><dd>{modelSelection.reasoning || 'Not reported'}</dd></div>
            <div><dt>Looks at pictures</dt><dd>{modelSelection.vision || 'Not configured'}</dd></div>
            <div><dt>Found in Ollama</dt><dd>{modelError ? 'Unavailable' : models === null ? 'Checking…' : `${models.length} installed`}</dd></div>
          </dl>
          {modelError && <p className="inline-error">{modelError}</p>}
          {!!models?.length && <ul className="model-list">{models.map(model => <li key={model.name}><code>{model.name}</code><small>{model.details?.parameter_size || 'size not reported'}</small></li>)}</ul>}
          {models && models.length > 0 && <>
            <label htmlFor="reasoning-model">Model that writes the routes</label>
            <select id="reasoning-model" value={chosenReasoning} onChange={e => setChosenReasoning(e.target.value)}>
              <option value="">Select installed model</option>
              {models.map(model => <option key={model.name} value={model.name}>{model.name}</option>)}
            </select>
            <label htmlFor="vision-model">Model that looks at pictures (optional)</label>
            <select id="vision-model" value={chosenVision} onChange={e => setChosenVision(e.target.value)}>
              <option value="">None</option>
              {models.map(model => <option key={model.name} value={model.name}>{model.name}</option>)}
            </select>
          </>}
          <div className="buttons">
            {models && models.length > 0 && <button type="button" className="quiet-button" disabled={!chosenReasoning || !!busy} onClick={() => client && invoke('select-models', async () => {
              const selected = await client.selectModels(chosenReasoning, chosenVision || null);
              setModelSelection({ reasoning: selected.reasoning, vision: selected.vision });
            }, 'Local model settings updated for this session.')}>Use these models</button>}
            <button type="button" className="link-button" onClick={() => client && invoke('models', async () => { const result = await client.models(); setModels(result.installed); setModelSelection({ reasoning: result.reasoning, vision: result.vision }); setChosenReasoning(result.reasoning ?? ''); setChosenVision(result.vision ?? ''); setModelError(''); })} disabled={!!busy}><Mark name="refresh" /> Refresh Ollama</button>
          </div>
        </section>
        <section>
          <h2>Connection</h2>
          <dl className="facts">
            <div><dt>My engine</dt><dd>{connected ? 'Connected' : 'Disconnected'}</dd></div>
            <div><dt>Address</dt><dd><code>127.0.0.1:{backendPort}</code></dd></div>
            <div><dt>Computer</dt><dd>{health ? (health.platform === 'nt' ? 'Windows' : 'Not Windows, so nothing can be automated') : 'Unavailable'}</dd></div>
            <div><dt>Work in progress</dt><dd>{health ? health.active_session_count : 'Unknown'}</dd></div>
          </dl>
          <div className="buttons"><button type="button" className="quiet-button" onClick={() => { setToken(''); setHealth(null); setFrame(null); setSession(null); setConnected(false); }}>Disconnect this window</button></div>
          <h2>Permissions</h2>
          <p className="note">I take pictures only when you ask. I touch a window only after you approve. The model runs on this computer.</p>
          {session && <div className="buttons"><button type="button" className="quiet-button" disabled={!!busy} onClick={() => client && invoke('revoke', () => client.revoke(session.app_executable), `Permission for ${session.app_executable} revoked.`)}>Revoke permission: {session.app_executable}</button></div>}
        </section>
      </div>}
    </div>

    {pickingWindow && <div className="picker-active" role="status"><div><strong>Click the window you want.</strong><small>You have 12 seconds. Piko does not record what you type.</small></div><button type="button" className="quiet-button" onClick={cancelWindowPicking}>Cancel</button></div>}
    {pickerOpen && <ApplicationPicker windows={applicationWindows} installed={installedApplications}
      chosen={pickerPurpose === 'coach' ? coachTarget : pickerPurpose === 'teach' ? teachTarget : pickerPurpose === 'skill' ? null : selectedTarget}
      goal={pickerPurpose === 'work' ? objective : ''} only={pickerPurpose === 'skill' ? pendingSkill?.executable : undefined} fetching={pickerFetching} busy={!!busy}
      onSelect={chooseApplicationWindow} onRefresh={() => void refreshApplicationWindows()}
      onPick={startWindowPicking} onLaunch={launchApplication} onClose={closePicker} />}

    <footer className="foot">
      <ol aria-label="Steps of a route">{STEPS.map(step => <li key={step.title} aria-current={connected && session && step.states.includes(session.state) ? 'step' : undefined}>{step.title}</li>)}</ol>
      <p>Alpha. Nothing leaves this computer.</p>
    </footer>
  </div>;
}
