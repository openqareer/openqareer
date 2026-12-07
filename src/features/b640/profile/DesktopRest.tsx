import { useState, type FormEvent, type ReactNode } from 'react';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { achievementGroups, offeredAchievements } from './achievementsModel';
import { languageLevel } from './desktopModel';
import { languageRow, recordRows, splitVisible, type RecordRow } from './profileModel';
import { EducationInline } from './DesktopEducationForm';
import { addSkill } from './SkillAdd';
import { SKILL_NAME_MAX } from './skillAddModel';
import { SkillItem } from './SkillItem';

const ENTRIES_VISIBLE = 3;

interface FoldProps {
  readonly title: string;
  readonly count?: number;
  readonly open?: boolean;
  readonly children: ReactNode;
}

function Fold({ title, count, open, children }: FoldProps) {
  return (
    <details className="fold" open={open}>
      <summary>
        <span>{title}</span>
        {count ? <span className="fold-n">{count}</span> : null}
      </summary>
      {children}
    </details>
  );
}

function Entry({ row }: { readonly row: RecordRow }) {
  return (
    <div className="entry">
      <div className="grow">
        <b>{row.title}</b>
        {row.sub}
      </div>
      {row.href ? (
        <Link className="ib" to={row.href} aria-label={`Изменить: ${row.title}`}>
          <Icon name="edit" />
        </Link>
      ) : null}
    </div>
  );
}

interface EntryFoldProps {
  readonly title: string;
  readonly rows: readonly RecordRow[];
  /** Запись, которая правится на месте (g09z), и её форма. */
  readonly editing?: { readonly id: string; readonly form: ReactNode };
}

function EntryFold({ title, rows, editing }: EntryFoldProps) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const everything = all || rows.some((row) => row.id === editing?.id);
  const { shown, rest } = splitVisible(rows, everything ? rows.length : ENTRIES_VISIBLE);
  return (
    <Fold title={title} count={rows.length} open={editing ? true : undefined}>
      <div className="entries">
        {shown.map((row) =>
          row.id === editing?.id ? (
            <div key={row.id}>{editing.form}</div>
          ) : (
            <Entry key={row.id} row={row} />
          ),
        )}
        {rest.length > 0 ? (
          <button type="button" className="btn is-quiet" onClick={() => setAll(true)}>
            {`Показать ещё ${rest.length}`}
          </button>
        ) : null}
      </div>
    </Fold>
  );
}

function LineFold({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly RecordRow[];
}) {
  if (rows.length === 0) return null;
  return (
    <Fold title={title} count={rows.length}>
      <p>{rows.map((row) => [row.title, row.sub].filter(Boolean).join(', ')).join(' · ')}</p>
    </Fold>
  );
}

function SkillForm() {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await addSkill(name);
      setName('');
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className="skill-add" noValidate onSubmit={(event) => void submit(event)}>
        <label htmlFor="mx-sk" className="vh">
          Новый навык
        </label>
        <input
          className="input"
          id="mx-sk"
          placeholder="Например, Primavera"
          maxLength={SKILL_NAME_MAX}
          value={name}
          readOnly={busy}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="btn is-line">
          Добавить
        </button>
      </form>
      {failed ? (
        <p className="err" role="alert">
          <Icon name="warn" />
          Навык не сохранился
        </p>
      ) : null}
    </>
  );
}

function Skills({ draft }: { readonly draft: ResumeDraft }) {
  const names = (draft.skills ?? []).map((skill) => skill.name.trim()).filter(Boolean);
  return (
    <Fold title="Навыки" open>
      <ul className="tags">
        {names.map((name) => (
          <SkillItem key={name} name={name} />
        ))}
      </ul>
      <SkillForm />
    </Fold>
  );
}

function Languages({ draft }: { readonly draft: ResumeDraft }) {
  const rows = draft.languages.flatMap((item) => {
    const row = languageRow(item);
    return row ? [{ id: row.id, title: row.name, sub: languageLevel(row.level) }] : [];
  });
  return <EntryFold title="Языки" rows={rows} />;
}

interface RestProps {
  readonly draft: ResumeDraft;
  /** p07c: эта запись об учёбе правится на месте. */
  readonly educationId?: string;
}

function Education({ draft, educationId }: RestProps) {
  const rows = recordRows(draft).education;
  const entry = draft.education.find((item) => item.id === educationId);
  const editing = entry
    ? { id: entry.id, form: <EducationInline key={entry.id} entry={entry} /> }
    : undefined;
  return (
    <>
      {educationId !== undefined && !entry ? (
        <>
          <p className="mx-miss">Такой записи в профиле нет</p>
          <Link className="btn is-quiet" to={buildNodePath('s01')}>
            Открыть профиль
          </Link>
        </>
      ) : null}
      <EntryFold title="Образование" rows={rows} editing={editing} />
    </>
  );
}

/** «Остальное в резюме»: все разделы профиля одной карточкой. */
export function DesktopRest({ draft, educationId }: RestProps) {
  const rows = recordRows(draft);
  const extras = achievementGroups(draft);
  const about = draft.candidate.about?.trim();
  const missing = offeredAchievements(draft);
  return (
    <section className="card" aria-labelledby="mx-rest">
      <div className="sec-h">
        <h2 id="mx-rest">Остальное в резюме</h2>
      </div>
      {about ? (
        <Fold title="О себе" open>
          <div className="entry">
            <p className="grow about">{about}</p>
          </div>
        </Fold>
      ) : null}
      <Education draft={draft} educationId={educationId} />
      <EntryFold title="Курсы и сертификаты" rows={rows.courses} />
      <Skills draft={draft} />
      <Languages draft={draft} />
      <LineFold title="Проекты" rows={rows.projects} />
      <LineFold title="Рекомендации" rows={rows.recommendations} />
      <LineFold title="Награды и публикации" rows={extras.awards.flatMap((g) => g.rows)} />
      <LineFold title="Организации и волонтёрство" rows={extras.orgs.flatMap((g) => g.rows)} />
      {missing.length > 0 ? (
        <div className="more-add">
          <span>Добавить:</span>
          {missing.map((kind) => (
            <Link className="chip" to={buildNodePath('p04')} key={kind}>
              <Icon name="plus" />
              {kind}
            </Link>
          ))}
        </div>
      ) : null}
    </section>
  );
}
