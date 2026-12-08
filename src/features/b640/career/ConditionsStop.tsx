import { useId, useState } from 'react';
import { Icon } from '../kit';
import type { ToggleList } from './ToggleChecks';

function StopEditor({ stop, id }: { readonly stop: ToggleList; readonly id: string }) {
  const [text, setText] = useState('');
  const add = () => {
    if (!text.trim()) return;
    stop.add(text.trim());
    setText('');
  };
  return (
    <div className="cc-stop-body" id={id}>
      <div className="chips" role="group" aria-label="Компании">
        {stop.items.map((item) => (
          <button
            className="chip"
            type="button"
            key={item}
            aria-pressed={stop.isOn(item)}
            onClick={() => stop.toggle(item)}
          >
            {stop.isOn(item) ? <Icon name="check" /> : null}
            {item}
          </button>
        ))}
      </div>
      <label htmlFor={`${id}-add`}>Компания</label>
      <input
        id={`${id}-add`}
        className="cc-input"
        type="text"
        value={text}
        placeholder="Например, Ладога Банк"
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={add}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          add();
        }}
      />
    </div>
  );
}

/** Стоп-лист строкой списка условий: значок, текст, «›»; правка раскрывается под строкой. */
export function ConditionsStop({ stop }: { readonly stop: ToggleList }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const names = stop.checked.join(', ');
  return (
    <div className="cc-stop">
      <button
        className="cc-stop-row"
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon name="building" />
        <span className="cc-stop-t">
          <b>Стоп-лист</b>
          {names ? <span>{names}</span> : null}
        </span>
        <Icon name="right" />
      </button>
      {open ? <StopEditor stop={stop} id={id} /> : null}
    </div>
  );
}
