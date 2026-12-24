import {
  addLabels,
  allTopics,
  dayAt,
  labelsOf,
  markerName,
  markersOf,
  removeLabel,
  setTask,
  taskOf,
  toggleMarker,
  type Day,
  type Task,
} from '@mindmap/core';
import { useId, useMemo, useState } from 'react';
import type { SectionProps } from '../Panel.tsx';
import { common, DateField, NumberField, Row, SelectField, useDraft } from './fields.tsx';
import { MarkerIcon, MarkerPicker } from './MarkerPicker.tsx';
import { Section } from './Section.tsx';

type Plan = Extract<Task, { kind: 'plan' }>;

/** Needs a React key made of the selected topics, so that what is half entered stays with them. */
export function ContentSection({ sheet, nodes, onEdit }: SectionProps) {
  const keys = nodes.map(node => node.key);
  const topics = nodes.map(node => node.topic);
  const labels = [...new Set(topics.flatMap(labelsOf))];
  const markers = [...new Set(topics.flatMap(markersOf))];
  const [isPicking, setIsPicking] = useState(false);
  const isEverywhere = (id: string) => topics.every(topic => markersOf(topic).includes(id));

  return (
    <Section title="Labels, markers and task" id="content">
      <Row label="Labels">
        {labels.map(label => (
          <span key={label} className="chip" title={label}>
            <span>{label}</span>
            <button type="button" aria-label={`Remove label ${label}`} onClick={() => onEdit(current => removeLabel(current, keys, label))}>
              ×
            </button>
          </span>
        ))}
        <LabelField sheet={sheet} present={labels} onAdd={added => onEdit(current => addLabels(current, keys, added))} />
      </Row>
      <Row label="Markers">
        {markers.map(id => (
          <button
            key={id}
            type="button"
            className="small icon"
            aria-label={`Remove ${markerName(id)}`}
            onClick={() => {
              // Toggling it on all of them would first give it to those without it.
              const having = nodes.filter(node => markersOf(node.topic).includes(id)).map(node => node.key);
              onEdit(current => toggleMarker(current, having, id));
            }}
          >
            <MarkerIcon id={id} />
          </button>
        ))}
        <button type="button" className="small" aria-label="Add a marker" aria-expanded={isPicking} onClick={() => setIsPicking(!isPicking)}>
          {isPicking ? 'Close' : 'Add…'}
        </button>
      </Row>
      {isPicking && <MarkerPicker active={markers.filter(isEverywhere)} onToggle={id => onEdit(current => toggleMarker(current, keys, id))} />}
      <TaskFields tasks={topics.map(taskOf)} onChange={change => onEdit(current => setTask(current, keys, change))} />
    </Section>
  );
}

interface LabelFieldProps extends Pick<SectionProps, 'sheet'> {
  present: string[];
  onAdd: (labels: string[]) => void;
}

function LabelField({ sheet, present, onAdd }: LabelFieldProps) {
  const list = useId();
  const used = useMemo(() => new Set(allTopics(sheet).flatMap(labelsOf)), [sheet]);
  // One that is chosen from the list can have a comma in it.
  const { draft, change, finish, onKeyDown } = useDraft(text => onAdd(used.has(text) ? [text] : text.split(',')));
  const suggestions = [...used].filter(label => !present.includes(label)).sort((a, b) => a.localeCompare(b));
  return (
    <>
      <input
        className="label-field"
        aria-label="Add a label"
        placeholder="Add a label"
        list={list}
        autoComplete="off"
        value={draft ?? ''}
        onChange={event => {
          const text = event.target.value;
          const isComposing = (event.nativeEvent as InputEvent).isComposing;
          change(text === '' ? null : text);
          if (!isComposing && text.trimEnd().endsWith(',')) finish();
        }}
        onBlur={finish}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          onKeyDown(event);
        }}
      />
      <datalist id={list}>
        {suggestions.map(label => (
          <option key={label} value={label} />
        ))}
      </datalist>
    </>
  );
}

const KINDS = [
  { value: 'none', name: 'None' },
  { value: 'check', name: 'Checkbox' },
  { value: 'plan', name: 'Planned' },
] as const;

interface TaskFieldsProps {
  tasks: (Task | null)[];
  onChange: (change: (task: Task | null) => Task | null) => void;
}

function TaskFields({ tasks, onChange }: TaskFieldsProps) {
  const kind = common(tasks.map(task => task?.kind ?? 'none'));
  const plans = tasks.filter(task => task?.kind === 'plan');
  const checks = tasks.filter(task => task?.kind === 'check');
  const setPlan = (change: Partial<Plan>) => onChange(task => (task?.kind === 'plan' ? { ...task, ...change } : task));
  return (
    <>
      <Row label="Task">
        <SelectField label="Task" value={kind} options={[...KINDS]} onChange={chosen => onChange(task => converted(task, chosen))} />
        {kind === 'check' && (
          <label className="check">
            <input
              type="checkbox"
              checked={checks.every(task => task.isDone)}
              ref={input => {
                if (input) input.indeterminate = common(checks.map(task => task.isDone)) === undefined;
              }}
              onChange={event => {
                const isDone = event.target.checked;
                onChange(task => (task?.kind === 'check' ? { kind: 'check', isDone } : task));
              }}
            />
            Done
          </label>
        )}
      </Row>
      {kind === 'plan' && (
        <>
          <Row label="Start">
            <DateField label="Start" value={common(plans.map(task => task.start))} onChange={start => setPlan({ start })} />
          </Row>
          <Row label="Due">
            <DateField label="Due" value={common(plans.map(task => task.due))} onChange={due => setPlan({ due })} />
          </Row>
          <Row label="Progress">
            <NumberField label="Progress" min={0} max={100} step={5} value={common(plans.map(task => Math.round(task.progress * 100)))} onChange={value => setPlan({ progress: value / 100 })} />
            <span className="quiet">%</span>
          </Row>
        </>
      )}
    </>
  );
}

function converted(task: Task | null, kind: (typeof KINDS)[number]['value']): Task | null {
  if (kind === 'none') return null;
  if (task?.kind === kind) return task;
  if (kind === 'check') return { kind, isDone: task?.kind === 'plan' && task.progress === 1 };
  const today: Day | null = dayAt(Date.now());
  return { kind, progress: task?.kind === 'check' && task.isDone ? 1 : 0, start: today, due: today };
}
