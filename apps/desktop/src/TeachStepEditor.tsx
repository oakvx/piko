import { useMemo } from 'react';
import type { Action, Plan, TeachAnalysis } from './types';
import { controlName } from './words';

type Target = TeachAnalysis['observed_targets'][number];
type Proof = 'changed' | 'text_contains' | 'enabled';

const PARAMETER = /^\{\{([a-z][a-z0-9_]{0,31})\}\}$/;
const WINDOW_ANSWERS: Action['expected'] = { automation_id: '@window', property: 'changed', value: null };
const PRESSED = new Set(['Button', 'CheckBox', 'RadioButton', 'TabItem', 'MenuItem', 'SplitButton', 'Hyperlink']);
const WRITTEN = new Set(['Edit', 'ComboBox', 'Document']);

function parsePlan(text: string): Plan | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || !('actions' in value) ||
        !Array.isArray(value.actions)) return null;
    return value as Plan;
  } catch {
    return null;
  }
}

export default function TeachStepEditor({
  value, onChange, targets,
}: {
  value: string;
  onChange: (value: string) => void;
  targets: Target[];
}) {
  const plan = useMemo(() => parsePlan(value), [value]);
  const edit = (change: (next: Plan) => void) => {
    if (!plan) return;
    const next = JSON.parse(JSON.stringify(plan)) as Plan;
    change(next);
    onChange(JSON.stringify(next, null, 2));
  };
  const usable = (kind: Action['kind']) => targets.filter(item => (kind === 'ui.set_text' ? WRITTEN : PRESSED).has(item.control_type));
  const choices = (items: Target[], current: string | null) => <>
    {!current && <option value="">Choose…</option>}
    {current && !items.some(item => item.automation_id === current) && <option value={current}>{controlName(current)}</option>}
    {items.map(item => <option key={item.automation_id} value={item.automation_id}>{controlName(item.automation_id)}</option>)}
  </>;
  const readBack = (id: string, text: string): Action['expected'] => ({ automation_id: id, property: 'text_equals', value: text });
  const addStep = (kind: Action['kind']) => {
    const id = usable(kind)[0]?.automation_id ?? '';
    const text = kind === 'ui.set_text' ? '' : null;
    edit(next => next.actions.push({
      kind, automation_id: id, text, keys: [], timeout_seconds: 5,
      expected: text === null ? { ...WINDOW_ANSWERS } : readBack(id, text),
    }));
  };

  if (!plan) {
    return <p className="inline-error">This is not valid JSON any more. Correct it below to go on.</p>;
  }
  return (
    <div className="step-editor" role="group" aria-label="The steps">
      {plan.actions.map((step, index) => {
        const writes = step.kind === 'ui.set_text';
        const parameter = step.text?.match(PARAMETER)?.[1];
        const proof = step.expected.property as Proof;
        const setText = (text: string) => edit(next => {
          const action = next.actions[index];
          action.text = text;
          action.expected = readBack(action.automation_id ?? '', text);
        });
        return <fieldset className="step" key={index}>
          <legend>Step {index + 1}</legend>
          <label htmlFor={`teach-target-${index}`}>{writes ? 'Write in' : 'Press'}</label>
          <select id={`teach-target-${index}`} value={step.automation_id ?? ''} required
            onChange={event => edit(next => {
              const action = next.actions[index];
              if (writes) action.expected.automation_id = event.target.value;
              action.automation_id = event.target.value;
            })}>{choices(usable(step.kind), step.automation_id)}</select>
          {writes ? <>
            <label className="consent"><input type="checkbox" checked={parameter !== undefined}
              onChange={event => setText(event.target.checked ? `{{text_${index + 1}}}` : '')} />
              <span>Ask me what to write every time</span></label>
            {parameter !== undefined ? <>
              <label htmlFor={`teach-parameter-${index}`}>What I call it when I ask, for example city</label>
              <input id={`teach-parameter-${index}`} value={parameter} maxLength={32} autoComplete="off"
                onChange={event => {
                  const name = event.target.value.toLowerCase().replaceAll(/[^a-z0-9_]+/g, '_');
                  if (/^[a-z]/.test(name)) setText(`{{${name}}}`);
                }} required />
            </> : <>
              <label htmlFor={`teach-text-${index}`}>What to write</label>
              <input id={`teach-text-${index}`} value={step.text ?? ''} autoComplete="off" maxLength={1000}
                onChange={event => setText(event.target.value)} required />
            </>}
          </> : <>
            <label htmlFor={`teach-proof-${index}`}>It worked when</label>
            <select id={`teach-proof-${index}`} value={proof}
              onChange={event => edit(next => {
                const chosen = event.target.value as Proof;
                const place = targets.find(item => item.control_type === 'Text') ?? targets[0];
                next.actions[index].expected = chosen === 'changed' ? { ...WINDOW_ANSWERS } : {
                  automation_id: place?.automation_id ?? '', property: chosen, value: chosen === 'enabled' ? true : '',
                };
              })}>
              <option value="changed">something in the window changes</option>
              <option value="text_contains">a text appears</option>
              <option value="enabled">something can be used</option>
              {!['changed', 'text_contains', 'enabled'].includes(proof) && <option value={proof}>as written in the JSON</option>}
            </select>
            {(proof === 'text_contains' || proof === 'enabled') && <>
              <label htmlFor={`teach-proof-target-${index}`}>{proof === 'enabled' ? 'What can be used' : 'Where it appears'}</label>
              <select id={`teach-proof-target-${index}`} value={step.expected.automation_id} required
                onChange={event => edit(next => { next.actions[index].expected.automation_id = event.target.value; })}>
                {choices(targets, step.expected.automation_id)}</select>
            </>}
            {proof === 'text_contains' && <>
              <label htmlFor={`teach-outcome-${index}`}>The text</label>
              <input id={`teach-outcome-${index}`} maxLength={1000} value={String(step.expected.value ?? '')} autoComplete="off"
                onChange={event => edit(next => { next.actions[index].expected.value = event.target.value; })} required />
            </>}
          </>}
          <button type="button" className="link-button" onClick={() => edit(next => { next.actions.splice(index, 1); })}>Take this step out</button>
        </fieldset>;
      })}
      <div className="buttons">
        <button type="button" className="quiet-button" disabled={plan.actions.length >= 24 || !usable('ui.click').length}
          onClick={() => addStep('ui.click')}>Add a press</button>
        <button type="button" className="quiet-button" disabled={plan.actions.length >= 24 || !usable('ui.set_text').length}
          onClick={() => addStep('ui.set_text')}>Add a text</button>
      </div>
    </div>
  );
}
