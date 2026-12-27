import type { AgentEvent, ApplicationWindow, InstalledApplication, WindowPickState, Demonstration, Health, ModelInfo, Observation, Plan, Session, Skill, TeachAnalysis } from './types';

const DEFAULT_ORIGIN = 'http://127.0.0.1:8765';

const identity = ({ window_handle, process_id, process_started_at }: ApplicationWindow) => ({ window_handle, process_id, process_started_at });

/** The credential lives only in React memory, never localStorage or the URL. */
export class PikoClient {
  constructor(private readonly token: string, private readonly origin = DEFAULT_ORIGIN) {}

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 100_000);
    try {
      const response = await fetch(`${this.origin}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          'Authorization': `Bearer ${this.token}`,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        },
        cache: 'no-store',
      });
      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          const data: unknown = await response.json();
          if (typeof data === 'object' && data !== null && 'detail' in data) {
            const message = (data as { detail: unknown }).detail;
            detail = typeof message === 'string' ? message : JSON.stringify(message);
          }
        } catch { /* retain HTTP error when the body is not JSON */ }
        throw new Error(detail);
      }
      return response.json() as Promise<T>;
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error('The local request took too long. Check the state of the session before you try again.');
      }
      if (error instanceof TypeError) throw new Error('Piko’s engine does not answer. Close Piko and open it again.');
      throw error;
    } finally {
      window.clearTimeout(timer);
    }
  }

  health() { return this.request<Health>('/health'); }
  coachStatus() {
    return this.request<{ active: boolean; stage: string; advice: string | null;
      observed_at: string | null; error: string | null; frames: number }>('/coach');
  }
  startCoach(executable: string, window_handle: number) {
    return this.request('/coach/start', { method: 'POST',
      body: JSON.stringify({ executable, window_handle, consent: true,
        interval_seconds: 4, seconds: 1800 }) });
  }
  stopCoach() { return this.request('/coach/stop', { method: 'POST' }); }
  setup() {
    return this.request<{
      stage: string; progress: number; error: string | null;
      reasoning: string | null; vision: string | null; running: boolean;
      ollama_installed: boolean; ollama_running?: boolean | null;
      hardware: { ram_gb: number; cpu_cores: number; gpu_vram_gb: number | null;
                  free_disk_gb: number; reasoning_model: string;
                  vision_model: string | null; estimate_download_gb: number; note: string };
    }>('/setup');
  }
  installLocalAI(reasoning_model: string, vision_model: string | null) {
    return this.request<Awaited<ReturnType<PikoClient['setup']>>>('/setup/install', { method: 'POST',
      body: JSON.stringify({ reasoning_model, vision_model, confirm_download: true }) });
  }
  models() { return this.request<{ installed: ModelInfo[]; reasoning: string | null; vision: string | null }>('/models'); }
  selectModels(reasoning_model: string, vision_model: string | null) {
    return this.request<{ reasoning: string; vision: string | null }>('/models/selection', {
      method: 'POST', body: JSON.stringify({ reasoning_model, vision_model }),
    });
  }
  sessions() { return this.request<Session[]>('/sessions'); }
  session(id: string) { return this.request<Session>(`/sessions/${encodeURIComponent(id)}`); }
  events(id: string) { return this.request<AgentEvent[]>(`/sessions/${encodeURIComponent(id)}/events`); }
  skills() { return this.request<Skill[]>('/skills'); }
  reviewSkill(slug: string, parameters: Record<string, string>, target: ApplicationWindow) {
    return this.request<Session>(`/skills/${encodeURIComponent(slug)}/review`, {
      method: 'POST', body: JSON.stringify({ authorize_foreground_app: true, parameters, ...identity(target) }),
    });
  }
  async exportSkill(slug: string): Promise<Blob> {
    const response = await fetch(`${this.origin}/skills/${encodeURIComponent(slug)}/export`, {
      headers: { Authorization: `Bearer ${this.token}` },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Skill export failed: HTTP ${response.status}`);
    return response.blob();
  }
  importSkill(archive_base64: string) {
    return this.request<{ name: string; status: string }>(`/skills/import`, {
      method: 'POST', body: JSON.stringify({ archive_base64 }),
    });
  }
  skillRevisions(slug: string) {
    return this.request<{ revisions: number[] }>(`/skills/${encodeURIComponent(slug)}/revisions`);
  }
  rollbackSkill(slug: string, revision: number) {
    return this.request(`/skills/${encodeURIComponent(slug)}/rollback/${revision}`, {
      method: 'POST',
    });
  }
  skillHistory(slug: string) {
    return this.request<Array<{ session_id: string; completed: boolean; timestamp: string }>>(
      `/skills/${encodeURIComponent(slug)}/history`);
  }
  windowCatalog() { return this.request<ApplicationWindow[]>('/windows/catalog'); }
  installedApplications() { return this.request<InstalledApplication[]>('/apps/installed'); }
  launchInstalledApp(app_id: string) {
    return this.request<{ launched: boolean; name: string }>('/apps/launch', {
      method: 'POST', body: JSON.stringify({ app_id, confirmed: true }),
    });
  }
  startWindowPick() {
    return this.request<WindowPickState>('/windows/pick/start', { method: 'POST' });
  }
  windowPickStatus() { return this.request<WindowPickState>('/windows/pick'); }
  cancelWindowPick() {
    return this.request<WindowPickState>('/windows/pick/cancel', { method: 'POST' });
  }
  windows(executable: string) {
    return this.request<Array<{ window_handle: number; title: string; executable: string; process_id: number; process_started_at: number }>>(
      `/windows?executable=${encodeURIComponent(executable)}`);
  }
  createSession(objective: string, executable: string,
    target?: { window_handle: number; process_id: number; process_started_at: number }, adaptive = false) {
    return this.request<Session>('/sessions', {
      method: 'POST', body: JSON.stringify({
        objective, executable, target_window_handle: target?.window_handle ?? null,
        target_process_id: target?.process_id ?? null,
        target_process_started_at: target?.process_started_at ?? null,
        allow_activate: target !== undefined, adaptive,
      }),
    });
  }
  grant(executable: string, profile: 'observe' | 'limited', session_id?: string) {
    return this.request('/permissions', { method: 'POST', body: JSON.stringify({ executable, profile, session_id }) });
  }
  revoke(executable: string) { return this.request(`/permissions/${encodeURIComponent(executable)}`, { method: 'DELETE' }); }
  async plan(id: string): Promise<Session> {
    // Local inference can take minutes on a CPU. A short API acknowledgement
    // plus status polling avoids AbortController terminating a slow plan.
    // No input is dispatched until the user reviews the completed route.
    await this.request<{ accepted: boolean }>(
      `/sessions/${encodeURIComponent(id)}/plan/start`, { method: 'POST' },
    );
    const deadline = Date.now() + 900_000;
    while (Date.now() < deadline) {
      await new Promise<void>(resolve => window.setTimeout(resolve, 1500));
      const current = await this.session(id);
      if (current.state === 'waiting_for_user') return current;
      if (current.state === 'failed' || current.state === 'cancelled') {
        throw new Error(current.error ||
          'Local planning failed. No action was performed.');
      }
      if (current.state === 'executing' || current.state === 'completed') {
        throw new Error('This session has already run without a new approval.');
      }
    }
    throw new Error('The local model is taking too long. Planning may still be running: check the session before you try again.');
  }
  execute(id: string, revision?: number) { return this.request(`/sessions/${id}/execute`, { method: 'POST', ...(revision === undefined ? {} : { body: JSON.stringify({ route_revision: revision }) }) }); }
  pause(id: string) { return this.request(`/sessions/${id}/pause`, { method: 'POST' }); }
  resume(id: string) { return this.request(`/sessions/${id}/resume`, { method: 'POST' }); }
  stop(id: string) { return this.request(`/sessions/${id}/stop`, { method: 'POST' }); }
  emergencyStop() { return this.request('/emergency-stop', { method: 'POST' }); }
  observe(id: string) { return this.request<Observation>(`/sessions/${encodeURIComponent(id)}/observation`); }
  teachStatus() { return this.request<{ recording: boolean; id: string | null }>('/teach/status'); }
  startTeach(target: ApplicationWindow, seconds: number) {
    return this.request<{ id: string; recording: boolean }>(`/teach/start?seconds=${seconds}`, {
      method: 'POST', body: JSON.stringify({ executable: target.executable, profile: 'observe', session_id: 'teach', ...identity(target) }),
    });
  }
  latestTeach() { return this.request<Demonstration>('/teach/latest'); }
  analyzeTeach(id: string) {
    return this.request<TeachAnalysis>(`/teach/${encodeURIComponent(id)}/analysis`);
  }
  saveTeachDraft(id: string, slug: string, description: string,
                 plan: Plan, confirmedUserCorrections: boolean) {
    return this.request(`/teach/${encodeURIComponent(id)}/draft`, {
      method: 'POST',
      body: JSON.stringify({
        slug, description, plan, confirmed_user_corrections: confirmedUserCorrections,
      }),
    });
  }
  stopTeach() { return this.request<Demonstration>('/teach/stop', { method: 'POST' }); }
  deleteTeach(id: string) { return this.request(`/teach/${encodeURIComponent(id)}`, { method: 'DELETE' }); }
  saveSkill(id: string, slug: string, description: string) {
    return this.request(`/sessions/${encodeURIComponent(id)}/save-skill`, {
      method: 'POST', body: JSON.stringify({ slug, description }),
    });
  }
}
