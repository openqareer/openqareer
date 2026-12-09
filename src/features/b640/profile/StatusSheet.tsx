import type {
  CandidateStatusPreview,
  CandidateStatusState,
  StatusChangeOption,
} from '../../../../shared/candidateStatus';
import { Button, Dialog, Icon, InfoTip, Link, useIsMobile } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { useShell } from '../shell/ShellContext';
import { BlockError, BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { ProfessionField } from './ProfessionField';
import { ProfileScreen } from './ProfileScreen';
import { getStatus, sameChoice, type StatusChoice, type StatusOptions } from './statusChoice';
import { statusHistoryLines } from './statusHistory';
import { resolvedOptions, usePreview, useStatusChange, type Preview } from './useStatusChange';
import './my-experience-sheets.css';
import './status-sheet.css';

interface PickProps {
  readonly state: CandidateStatusState;
  readonly choice: StatusChoice;
  readonly onPick: (choice: StatusChoice) => void;
}

function Options({ state, choice, onPick }: PickProps) {
  return (
    <fieldset className="mx-opts">
      <legend className="vh">Статус</legend>
      {state.statuses.map((option) => (
        <label key={option.id} className="mx-opt">
          <input
            type="radio"
            name="status"
            value={option.id}
            checked={choice.status === option.id}
            onChange={() => onPick({ ...choice, status: option.id })}
          />
          <span>
            <span className="t">
              {option.label}
              {option.id === state.current.status ? <span className="now">Текущий</span> : null}
            </span>
            <span className="d">{option.caption}</span>
          </span>
          <span className="mark" aria-hidden="true">
            <Icon name="check" />
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function ChangeList({
  title,
  lines,
}: {
  readonly title: string;
  readonly lines: readonly string[];
}) {
  if (lines.length === 0) return null;
  return (
    <div>
      <h4>{title}</h4>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

interface NowProps {
  readonly preview: CandidateStatusPreview;
  readonly options: StatusOptions;
  readonly onToggle: (option: StatusChangeOption, checked: boolean) => void;
}

function RightNow({ preview, options, onToggle }: NowProps) {
  const working = preview.to === 'working';
  if (preview.options.length === 0 && !working) return null;
  return (
    <section className="mx-blk" aria-labelledby="mx-st-now">
      <h3 id="mx-st-now">Можно сразу</h3>
      {preview.options.map((option) => (
        <label key={option.key} className="mx-cbx">
          <input
            type="checkbox"
            name={option.key}
            checked={options[option.key] ?? option.checked}
            onChange={(event) => onToggle(option, event.target.checked)}
          />
          <span>{option.label}</span>
        </label>
      ))}
      {working ? (
        <Link className="btn is-quiet" to={buildNodePath('d01a')}>
          <Icon name="diary" />
          До выхода: план в «Дневнике»
        </Link>
      ) : null}
    </section>
  );
}

function Changes({ preview, ...rest }: { readonly preview: Preview } & Omit<NowProps, 'preview'>) {
  if (preview.state === 'loading') return <BlockSkeleton label="Считаем, что изменится" />;
  if (preview.state === 'error') {
    return <BlockError text="Не удалось показать, что изменится." onRetry={preview.retry} />;
  }
  const shown = preview.preview;
  if (shown.unchanged) return null;
  return (
    <>
      <section className="mx-blk mx-chg" aria-labelledby="mx-st-chg">
        <h3 id="mx-st-chg">Что изменится</h3>
        <ChangeList title="Появится на «Сегодня»" lines={shown.appears} />
        <ChangeList title="Уйдёт" lines={shown.leaves} />
        <ChangeList title="Останется" lines={shown.stays} />
      </section>
      <RightNow preview={shown} {...rest} />
    </>
  );
}

const whoSees = <InfoTip label="Кто видит статус" text="Ваш статус видите только вы" />;

function History({ state }: { readonly state: CandidateStatusState }) {
  const mobile = useIsMobile();
  return (
    <section className="mx-blk" aria-labelledby="mx-st-hist">
      <h3 id="mx-st-hist">
        История статуса
        {mobile ? null : whoSees}
      </h3>
      <ul className="mx-hist">
        {statusHistoryLines(state.history).map((line) => (
          <li key={line.id}>
            <b>{line.title}</b> {line.period}
          </li>
        ))}
      </ul>
      <Link className="btn is-quiet" to={buildNodePath('p10')}>
        История изменений
      </Link>
    </section>
  );
}

interface FootProps {
  readonly shown: CandidateStatusPreview;
  readonly options: StatusOptions;
  readonly saving: boolean;
  readonly failed: boolean;
  readonly onSave: () => void;
}

function Foot({ shown, options, saving, failed, onSave }: FootProps) {
  const pause = resolvedOptions(shown, options).pauseAutoApply === true;
  return (
    <>
      {failed ? (
        <p className="li-err" role="alert">
          <Icon name="warn" />
          Статус не сохранился
        </p>
      ) : null}
      <Button variant="primary" busy={saving} onClick={onSave}>
        {pause ? 'Сменить статус и поставить паузу' : 'Сменить статус'}
      </Button>
      <p className="mx-note">До конца дня можно вернуть прежний статус на «Сегодня»</p>
    </>
  );
}

interface SheetProps {
  readonly state: CandidateStatusState;
  readonly onClose: () => void;
}

function Ready({ state, onClose }: SheetProps) {
  const { search } = useShell();
  const { choice, options, saving, failed, pick, save, setOptions } = useStatusChange(
    state,
    search,
  );
  const preview = usePreview(choice);
  const mobile = useIsMobile();
  const shown = preview.state === 'ready' ? preview.preview : null;
  const canSave = shown !== null && !sameChoice(choice, state);
  return (
    <Dialog
      open
      title="Статус поиска"
      titleExtra={mobile ? whoSees : undefined}
      className="mx-sheet mx-status"
      onClose={onClose}
      footer={
        canSave ? (
          <Foot
            shown={shown}
            options={options}
            saving={saving}
            failed={failed}
            onSave={() => void save(shown)}
          />
        ) : undefined
      }
    >
      <p className="mx-lead">Подстроим «Сегодня» и «Карьеру» под вашу задачу</p>
      <Options state={state} choice={choice} onPick={pick} />
      <ProfessionField choice={choice} onPick={pick} />
      <Changes
        preview={preview}
        options={options}
        onToggle={(option, checked) => setOptions({ ...options, [option.key]: checked })}
      />
      <History state={state} />
    </Dialog>
  );
}

/** s02: лист над «Профилем» — справа на широком окне (g08s), снизу на 390 (profile#status). */
export function StatusSheet({ node }: { readonly node: B640Node }) {
  const { navigate } = useShell();
  const status = useLoad(getStatus);
  const close = () => navigate(buildNodePath('s01'));
  return (
    <>
      <ProfileScreen node={node} />
      {status.state === 'ready' ? (
        <Ready state={status.data} onClose={close} />
      ) : (
        <Dialog open title="Статус поиска" className="mx-sheet mx-status" onClose={close}>
          {status.state === 'loading' ? (
            <BlockSkeleton label="Загружаем статус" rows={5} />
          ) : (
            <BlockError text="Не удалось загрузить статус." onRetry={status.retry} />
          )}
        </Dialog>
      )}
    </>
  );
}
