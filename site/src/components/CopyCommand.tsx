import { useEffect, useRef, useState } from 'react';
import { en } from '../i18n/en.ts';
import { copyText } from '../lib/clipboard.ts';

/** A command with a Copy button. The button copies exactly the text shown. */
export function CopyCommand({ command, label }: { command: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(command);
    setState(ok ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), 2000);
  };

  return (
    <div className="command">
      <span className="command-label">{label}</span>
      <div className="command-row">
        <code className="command-text">{command}</code>
        <button type="button" className={`button copy-button${state === 'copied' ? ' is-copied' : ''}`} onClick={copy} aria-label={en.copy.label(label)}>
          {state === 'copied' ? en.copy.copied : en.copy.copy}
        </button>
      </div>
      <span className="visually-hidden" role="status">
        {state === 'copied' ? en.copy.announce(command) : state === 'failed' ? en.copy.failed : ''}
      </span>
      {state === 'failed' && <p className="command-error">{en.copy.failed}</p>}
    </div>
  );
}
