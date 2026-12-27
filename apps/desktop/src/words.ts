import type { Action, AgentEvent } from './types';

/** What a person calls a control. Windows ids are only a last resort. */
export function controlName(id: string | null, label?: string | null): string {
  if (label) return label;
  if (!id || id === '@window') return 'the window';
  const last = id.split('::').filter(part => part && !part.startsWith('#')).at(-1) ?? id;
  return last.replaceAll(/([a-z])([A-Z])/g, '$1 $2').replaceAll(/[_-]+/g, ' ');
}

const quote = (text: string) => `“${text.length > 90 ? `${text.slice(0, 89)}…` : text}”`;
const KEY_NAMES: Record<string, string> = { enter: 'Enter', escape: 'Esc', tab: 'Tab', ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt' };
const keyNames = (keys: string[]) => keys.map(key => KEY_NAMES[key] ?? key.toUpperCase()).join(' + ');

/** One step, said the way you would say it to someone sitting next to you. */
export function stepWords(action: Action): string {
  const name = quote(controlName(action.automation_id, action.label));
  switch (action.kind) {
    case 'ui.click': return `Press ${name}`;
    case 'ui.set_text':
      if (!action.text) return `Empty ${name}`;
      return action.mode === 'append' ? `Add ${quote(action.text)} to ${name}` : `Write ${quote(action.text)} in ${name}`;
    case 'keyboard.hotkey': return `Press ${keyNames(action.keys)}`;
    default: return 'Wait';
  }
}

/** How Piko knows that the step worked. */
export function proofWords(action: Action): string {
  const { property, value, automation_id: id } = action.expected;
  const own = id === action.automation_id;
  const name = own ? 'it' : id === '@window' ? 'the window' : quote(controlName(id));
  switch (property) {
    case 'changed': return id === '@window' ? 'I go on only if the window answers.' : `I go on only if ${own ? 'its state' : name} changes.`;
    case 'shows_number': return `The display must show ${String(value)}.`;
    case 'text_contains': return own ? 'I read it back to check.' : `${name} must contain ${quote(String(value))}.`;
    case 'text_equals': return own ? 'I read it back to check.' : `${name} must say ${quote(String(value))}.`;
    case 'enabled': return `I go on when ${name} ${value ? 'can be used' : 'can no longer be used'}.`;
    case 'exists': return `I go on when I see ${name}.`;
    case 'window_title_changed': return 'The title of the window must change.';
    default: return 'Something new must appear in the window.';
  }
}

const ACTIONS: Record<string, string> = {
  'ui.click': 'Pressing', 'ui.set_text': 'Writing', 'keyboard.hotkey': 'Pressing a key', 'wait.condition': 'Waiting',
};
const STATES: Record<string, string> = {
  observing: 'I read the window', analyzing: 'I worked out what to do', planning: 'I wrote the route',
  waiting_for_user: 'I waited for your approval', paused: 'Paused', completed: 'Done and checked',
  failed: 'I stopped', cancelled: 'Cancelled',
};

/** A line for "What happened", or null when the event says nothing new to a person. */
export function eventWords(event: AgentEvent): string | null {
  const { payload } = event;
  const step = typeof payload.index === 'number' ? `Step ${payload.index + 1}` : 'A step';
  if (event.type === 'action.requested') return `${step}: ${(ACTIONS[String(payload.action)] ?? 'working').toLowerCase()}`;
  if (event.type === 'verification.completed') return payload.verified ? `${step}: checked` : `${step}: I did not see the result`;
  if (event.type === 'action.failed') return `${step}: not done`;
  if (event.type === 'route.review_required') return 'I wrote the next steps';
  if (event.type.startsWith('session.')) return STATES[event.type.slice(8)] ?? null;
  return null;
}

/** Why a recording ended by itself. */
export function recordingEnd(reason: string): string {
  return ({
    native_scope_denied: 'You left the window, so I stopped watching.',
    window_changed: 'You left the window, so I stopped watching.',
    password_field: 'A password field appeared, so I stopped watching.',
    authorization_lost: 'The permission ended, so I stopped watching.',
  } as Record<string, string>)[reason] ?? 'I stopped watching.';
}
