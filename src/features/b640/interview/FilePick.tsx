import { useId, type ChangeEvent } from 'react';
import { Icon } from '../kit';

export function FilePick(props: {
  readonly label: string;
  readonly quiet?: boolean;
  readonly onPick: (file: File) => void;
}) {
  const id = useId();
  function change(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (picked) props.onPick(picked);
  }
  return (
    <label className={props.quiet ? 'row-act' : 'btn is-primary'} htmlFor={id}>
      {props.quiet ? null : <Icon name="upload" />}
      {props.label}
      <input id={id} className="vh" type="file" accept="audio/*,video/mp4" onChange={change} />
    </label>
  );
}
