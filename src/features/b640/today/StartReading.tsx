import type { ResumeDraft } from '../../resume/resumeTypes';
import { Button, Icon } from '../kit';
import { CityQuestion } from './StartCity';

interface ReadingRow {
  readonly title: string;
  readonly detail?: string;
  readonly state: string;
  readonly tone: 'is-ok' | 'is-run' | 'is-wait';
}

/** Пока черновика нет, читаются места работы; с ним они готовы и идут навыки. */
function readingRows(draft: ResumeDraft | undefined): readonly ReadingRow[] {
  const places = draft?.experience.length ?? 0;
  const last: ReadingRow = { title: 'Кем вы можете работать', state: 'дальше', tone: 'is-wait' };
  if (places === 0) {
    return [
      { title: 'Места работы', state: 'идёт', tone: 'is-run' },
      { title: 'Навыки и образование', state: 'дальше', tone: 'is-wait' },
      last,
    ];
  }
  return [
    { title: 'Места работы', detail: `Нашли ${places}`, state: 'готово', tone: 'is-ok' },
    { title: 'Навыки и образование', detail: 'Читаем', state: 'идёт', tone: 'is-run' },
    last,
  ];
}

/** Макет o03 «Читаем ваше резюме». */
export function ReadingStep({
  draft,
  onFinish,
}: {
  readonly draft?: ResumeDraft;
  readonly onFinish: () => void;
}) {
  const noCity = draft && !draft.candidate.contact?.location?.trim();
  return (
    <section className="st-card st-next" aria-labelledby="st-next-t" aria-live="polite">
      <h2 id="st-next-t">Читаем ваше резюме</h2>
      <p>Можно уйти в любой раздел. Итог появится здесь и в уведомлениях.</p>
      <ol className="st-steps">
        {readingRows(draft).map((row) => (
          <li className={row.tone} key={row.title}>
            <span className="st-dot">{row.tone === 'is-ok' ? <Icon name="check" /> : null}</span>
            <div>
              <div className="st-step-t">{row.title}</div>
              {row.detail ? <div className="st-step-d">{row.detail}</div> : null}
            </div>
            <span className="st-step-s">{row.state}</span>
          </li>
        ))}
      </ol>
      {noCity ? <CityQuestion /> : null}
      <div className="st-act">
        <Button variant="primary" disabled>
          Показать роли
        </Button>
        <Button variant="quiet" onClick={onFinish}>
          Пропустить
        </Button>
      </div>
    </section>
  );
}
