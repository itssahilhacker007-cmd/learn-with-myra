import React, { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { MissionOwner, MissionPhase, MissionSnapshot } from './missionState';

const labels = {
  enter: 'Start', pause: 'Pause', resume: 'Resume', complete: 'Finish interaction',
  exit: 'Exit', guidance: 'Guidance', content: 'Interaction',
};
const status: Record<MissionPhase, string> = {
  unavailable: 'Interaction unavailable.', ready: 'Ready to start.', loading: 'Loading interaction.',
  active: 'Interaction active.', paused: 'Interaction paused.', completing: 'Finishing interaction.',
  completed: 'You finished this interaction.', disposed: 'Interaction closed.',
};

type StudentAction = 'enter' | 'pause' | 'resume' | 'complete';
const buttons: Partial<Record<MissionPhase, StudentAction[]>> = {
  ready: ['enter'], active: ['pause', 'complete'], paused: ['resume'],
};

interface Props {
  owner: MissionOwner;
  title: string;
  description: string;
  lang?: string;
  labels?: Partial<typeof labels>;
  statusText?: Partial<typeof status>;
  actions: readonly StudentAction[];
  // A child draft can change before React commits updated action availability.
  canComplete?: () => boolean;
  onExit: () => void;
  // Resolve with owner.act('loaded' or 'completed', pending) when presentation work ends.
  onPending: (pending: MissionSnapshot) => void;
  children: (isCurrent: () => boolean) => React.ReactNode;
  guidance?: React.ReactNode;
}

export function missionHandlers(props: Props, view: MissionSnapshot, committed: React.RefObject<Props | null>) {
  const { owner, onExit, onPending } = props;
  const isCurrent = () => committed.current === props && owner.snapshot() === view;
  function perform(action: StudentAction) {
    if (!isCurrent() || !props.actions.includes(action)) return;
    if (action === 'complete' && props.canComplete) {
      if (view.phase !== 'active' || props.canComplete() !== true || !isCurrent() || !props.actions.includes(action)) return;
    }
    if (!owner.act(action, view)) return;
    const pending = owner.snapshot();
    if (committed.current === props && (pending.phase === 'loading' || pending.phase === 'completing')) {
      onPending(pending);
    }
  }

  function exit() {
    if (view.phase === 'disposed' || !isCurrent()) return;
    owner.dispose();
    // Disposal replaces the snapshot. Its subscribers may also replace or unmount the host.
    if (committed.current === props) onExit();
  }
  return { isCurrent, perform, exit };
}

// Import mission.css alongside the shell in the future presentation entry point.
export function MissionShell(props: Props) {
  const { owner, title, description, actions, guidance, children } = props;
  const view = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  const heading = useId();
  const committed = useRef<Props | null>(null);
  useLayoutEffect(() => {
    committed.current = props;
    return () => { committed.current = null; };
  }, [props]);
  const { isCurrent, perform, exit } = missionHandlers(props, view, committed);
  const copy = { ...labels, ...props.labels };

  return <section className="mission-shell" aria-labelledby={heading} lang={props.lang}>
    <header>
      <h2 id={heading} dir="auto">{title}</h2>
      <p dir="auto">{description}</p>
    </header>
    <p className="mission-status" role="status" aria-atomic="true" dir="auto">
      {props.statusText?.[view.phase] ?? status[view.phase]}
    </p>
    {view.phase === 'active' && <div className="mission-layout">
      <section aria-label={copy.content}>{children(isCurrent)}</section>
      {guidance != null && <aside aria-label={copy.guidance}>{guidance}</aside>}
    </div>}
    <div className="mission-actions">
      {buttons[view.phase]?.map(action => <button type="button" key={action}
        disabled={!actions.includes(action)} onClick={() => perform(action)}>{copy[action]}</button>)}
      {view.phase !== 'disposed' && <button type="button" className="mission-exit" onClick={exit}>{copy.exit}</button>}
    </div>
  </section>;
}
