import { useState, type FormEvent, type ReactNode } from 'react';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { achievementGroups, offeredAchievements } from './achievementsModel';
import { languageLevel } from './desktopModel';
import { languageRow, recordRows, splitVisible, type RecordRow } from './profileModel';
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

function EntryFold({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly RecordRow[];
}) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  const { shown, rest } = splitVisible(rows, all ? rows.length : ENTRIES_VISIBLE);
  return (
    <Fold title={title} count={rows.length}>
      <div className="entries">
        {shown.map((row) => (
          <Entry key={row.id} row={row} />
        ))}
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

/** «Остальное в резюме»: все разделы профиля одной карточкой. */
export function DesktopRest({ draft }: { readonly draft: ResumeDraft }) {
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
      <EntryFold title="Образование" rows={rows.education} />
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
