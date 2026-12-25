import { useId } from 'react';
import type { AgentState } from './types';

export type PikoState = AgentState | 'offline';

/* Same silhouette and colours as brand/tools/mark.mjs, drawn flat, plus two arms for the gestures. */
const BODY = 'M64.5-44C64.5-97.6 45.5-126 0-126S-64.5-97.6-64.5-44C-64.5-12.2-58.9 0 0 0S64.5-12.2 64.5-44Z';
const FEET = 'M-42.5-5a18 10 0 0 0 36 0zM42.5-5a18 10 0 0 1-36 0z';
const CAP = 'M-22.8-133.4C-22.8-143-14.6-146.6 0-146.6S22.8-143 22.8-133.4c0 2.6-1.6 3.6-3.6 3.6h-38.4c-2 0-3.6-1-3.6-3.6z';

type Arm = 'down' | 'up' | 'forward';
type Eyes = 'open' | 'side' | 'low' | 'happy' | 'half' | 'asleep';

/** What Piko does with its body for every state the backend can report. */
const POSE: Record<PikoState, { eyes: Eyes; right: Arm; left: Arm; mouth: 'smile' | 'flat' | 'worried'; says: string }> = {
  idle: { eyes: 'open', right: 'down', left: 'down', mouth: 'smile', says: 'ready' },
  observing: { eyes: 'side', right: 'down', left: 'down', mouth: 'flat', says: 'reading the window' },
  analyzing: { eyes: 'side', right: 'down', left: 'down', mouth: 'flat', says: 'reading the window' },
  planning: { eyes: 'side', right: 'down', left: 'down', mouth: 'flat', says: 'writing a route' },
  waiting_for_user: { eyes: 'open', right: 'up', left: 'down', mouth: 'smile', says: 'hand up, waiting for your approval' },
  executing: { eyes: 'low', right: 'forward', left: 'down', mouth: 'flat', says: 'acting' },
  verifying: { eyes: 'side', right: 'down', left: 'down', mouth: 'flat', says: 'checking the result' },
  paused: { eyes: 'half', right: 'down', left: 'down', mouth: 'flat', says: 'paused' },
  completed: { eyes: 'happy', right: 'down', left: 'down', mouth: 'smile', says: 'done and checked' },
  failed: { eyes: 'open', right: 'up', left: 'up', mouth: 'worried', says: 'both hands up, stopped' },
  cancelled: { eyes: 'half', right: 'down', left: 'down', mouth: 'flat', says: 'stopped' },
  offline: { eyes: 'asleep', right: 'down', left: 'down', mouth: 'flat', says: 'asleep, not connected' },
};

const ARMS: Record<Arm, { path: string; hand: string }> = {
  down: { path: 'M60-56C75-53 81-41 79-28', hand: 'translate(78 -21) rotate(172) scale(.74)' },
  up: { path: 'M60-56C80-58 92-76 91-99', hand: 'translate(91 -106) rotate(6)' },
  forward: { path: 'M60-52C76-49 84-50 92-55', hand: 'translate(98 -58) rotate(70)' },
};

function PikoArm({ pose, mirrored }: { pose: Arm; mirrored?: boolean }) {
  const arm = ARMS[pose];
  return <g className={`glyph-arm glyph-arm--${pose}`} transform={mirrored ? 'scale(-1 1)' : undefined}>
    <path d={arm.path} stroke="var(--honey-edge)" strokeWidth="15" />
    <path d={arm.path} stroke="var(--honey)" strokeWidth="11" />
    <g className="glyph-hand" transform={arm.hand}>
      <path d="M-7-8l-5-11M0-9v-14M7-8l5-11M-8 0l-10-6" stroke="var(--honey-edge)" strokeWidth="11.5" />
      <circle r="12" fill="var(--honey-edge)" stroke="none" />
      <path d="M-7-8l-5-11M0-9v-14M7-8l5-11M-8 0l-10-6" stroke="var(--honey-light)" strokeWidth="7.5" />
      <circle r="10" fill="var(--honey-light)" stroke="none" />
    </g>
  </g>;
}

function PikoEyes({ look }: { look: Eyes }) {
  if (look === 'happy' || look === 'asleep') {
    const arc = look === 'happy' ? 'M-8 4q8-13 16 0' : 'M-8-2q8 9 16 0';
    return <g stroke="var(--ink)" strokeWidth="5" strokeLinecap="round">
      <path d={arc} transform="translate(-17 -74)" /><path d={arc} transform="translate(17 -74)" />
    </g>;
  }
  const [dx, dy] = look === 'side' ? [6, -2] : look === 'low' ? [5, 6] : [0, 0];
  return <g className="glyph-eyes" transform={`translate(${dx} ${dy})`}>
    {[-17, 17].map(x => <g key={x} className="glyph-eye">
      <rect x={x - 6.5} y={look === 'half' ? -76 : -84} width="13" height={look === 'half' ? 9 : 20} rx={look === 'half' ? 4.5 : 6.5} fill="var(--ink)" />
      {look !== 'half' && <circle cx={x - 2} cy="-79" r="2.3" fill="#fff" />}
    </g>)}
  </g>;
}

const MOUTH = { smile: 'M-7-58.5q7 7.5 14 0', flat: 'M-5-55.5h10', worried: 'M-7-54q7-7.5 14 0' };

/** Piko itself. What it does always comes from the real session state, never from a timer. */
export default function PikoGlyph({ state = 'idle' }: { state?: PikoState }) {
  const pose = POSE[state], id = useId().replace(/[^\w-]/g, '');
  return (
    <svg className={`piko-glyph piko-glyph--${state}`} viewBox="-130 -154 260 162" fill="none" strokeLinecap="round"
      role="img" aria-label={`Piko, ${pose.says}`}>
      <defs>
        <radialGradient id={`${id}-jelly`} gradientUnits="userSpaceOnUse" cx="-6" cy="-72" r="84">
          <stop offset="0" stopColor="var(--honey-light)" /><stop offset=".48" stopColor="var(--honey)" /><stop offset="1" stopColor="var(--honey-deep)" />
        </radialGradient>
        <linearGradient id={`${id}-button`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--red-light)" /><stop offset=".45" stopColor="var(--red)" /><stop offset="1" stopColor="var(--red-dark)" />
        </linearGradient>
        <clipPath id={`${id}-shape`}><path d={BODY} /></clipPath>
      </defs>
      <PikoArm pose={pose.right} />
      <PikoArm pose={pose.left} mirrored />
      <path d={FEET} fill="var(--honey-deep)" />
      <path d={BODY} fill={`url(#${id}-jelly)`} />
      <g clipPath={`url(#${id}-shape)`}>
        <path d={BODY} stroke="var(--honey-edge)" strokeOpacity=".55" strokeWidth="7" />
        <path d="M-46-84c3-13 10-22 21-27" stroke="#fff" strokeOpacity=".75" strokeWidth="5.5" />
      </g>
      <g transform="translate(0 -122.5) scale(1.22) translate(0 122.5)">
        <rect x="-20.6" y="-127.6" width="41.2" height="5.6" rx="2.2" fill="var(--paper)" />
        <rect x="-13.6" y="-131" width="27.2" height="3.6" fill="var(--ink)" />
        <path d={CAP} fill={`url(#${id}-button)`} />
        <path d="M-14-141.8c3.8-1.7 8.4-2.2 13-2.2" stroke="#fff" strokeOpacity=".8" strokeWidth="2" />
      </g>
      <PikoEyes look={pose.eyes} />
      <path d={MOUTH[pose.mouth]} stroke="var(--ink)" strokeWidth="3.4" />
    </svg>
  );
}

/** Piko standing in its pool of light. No light when there is nothing it may look at. */
export function PikoStage({ state = 'idle' }: { state?: PikoState }) {
  const id = useId().replace(/[^\w-]/g, '');
  return <div className={`stage${state === 'offline' ? ' stage--dark' : ''}`} aria-hidden="true">
    <svg className="stage-light" viewBox="0 0 400 300" fill="none">
      <defs>
        <linearGradient id={`${id}-cone`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffc476" stopOpacity=".34" /><stop offset="1" stopColor="#ffb45c" stopOpacity=".05" /></linearGradient>
        <radialGradient id={`${id}-pool`}><stop offset=".25" stopColor="#ffd089" stopOpacity=".95" /><stop offset=".62" stopColor="#e9b26c" stopOpacity=".42" /><stop offset="1" stopColor="#d89a55" stopOpacity=".2" /></radialGradient>
      </defs>
      <path d="M176 0h48l134 258a158 24 0 0 1-316 0z" fill={`url(#${id}-cone)`} />
      <ellipse cx="200" cy="262" rx="158" ry="24" fill={`url(#${id}-pool)`} />
    </svg>
    <PikoGlyph state={state} />
  </div>;
}
