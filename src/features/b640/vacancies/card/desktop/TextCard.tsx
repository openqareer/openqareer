import { useState, type ReactNode } from 'react';
import type { VacancyFitView } from '../../../../../../shared/vacancyFit';
import { useVacancyDetail, type VacancyDetailText } from '../../../../vacancies/vacancyDetailApi';
import { Icon } from '../../../kit';
import { textBlocks } from '../textBlocks';
import { vacancySections, type RequirementLine } from '../vacancyTextView';
import type { SourceLink } from '../VacancyText';
import { ErrorRow, Notice, Skeleton } from './parts';

export interface TextCardProps {
  readonly clusterId: string;
  readonly fit: VacancyFitView | undefined;
  /** Ссылка на площадку вакансии. */
  readonly source: SourceLink | undefined;
  /** «Опубликована 27.11 · Ольга Савина, рекрутер». */
  readonly footer: string;
}

function List({ title, items }: { readonly title: string; readonly items: readonly ReactNode[] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3>{title}</h3>
      <ul>
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </>
  );
}

const marked = (lines: readonly RequirementLine[]): ReactNode[] =>
  lines.map(({ text, mark }) =>
    mark ? (
      <>
        {text} <span className="vc2-warn-pill">{mark === 'частично' ? mark : 'нет в опыте'}</span>
      </>
    ) : (
      text
    ),
  );

function Body({
  detail,
  fit,
}: {
  readonly detail: VacancyDetailText;
  readonly fit: VacancyFitView | undefined;
}) {
  const sections = detail.brief ? vacancySections(detail.brief, fit) : null;
  if (!sections) {
    return (
      <>
        {textBlocks(detail.description || detail.brief?.opening || '').map((block, index) =>
          block.kind === 'h' ? <h3 key={index}>{block.text}</h3> : <p key={index}>{block.text}</p>,
        )}
      </>
    );
  }
  return (
    <>
      {detail.brief?.opening ? <p>{detail.brief.opening}</p> : null}
      <List title="Задачи" items={sections.duties} />
      <List title="Требования" items={marked(sections.requirements)} />
      <List title="Будет плюсом" items={marked(sections.wishes ?? [])} />
      <List title="Условия" items={sections.conditions} />
    </>
  );
}

function SourceButton({ source, label }: { readonly source: SourceLink; readonly label?: string }) {
  return (
    <a className="btn is-quiet vc2-src" href={source.url} target="_blank" rel="noopener noreferrer">
      <Icon name="out" />
      {label ?? source.label}
    </a>
  );
}

function ReadText({
  clusterId,
  fit,
  source,
  footer,
  onRetry,
}: TextCardProps & { onRetry: () => void }) {
  const state = useVacancyDetail(clusterId, true);
  if (state.status === 'failed') {
    return (
      <section className="vc2-card">
        <ErrorRow text="Не удалось загрузить текст." onRetry={onRetry} />
      </section>
    );
  }
  if (state.status !== 'ready' || state.detail.pending) {
    return <Skeleton label="Читаем текст вакансии" />;
  }
  if (state.detail.textHidden) {
    return (
      <Notice title="Текст вакансии скрыт" text="Работодатель показывает его только после отклика.">
        {source ? (
          <SourceButton
            source={source}
            label={source.label.replace(/^Открыть на /u, 'Открыть вакансию на ')}
          />
        ) : null}
      </Notice>
    );
  }
  return (
    <details className="vc2-card vc2-text">
      <summary>
        <Icon name="file" className="vc2-text-ico" />
        <h2>Текст вакансии</h2>
        <Icon name="down" className="vc2-text-chev" />
      </summary>
      <div>
        <Body detail={state.detail} fit={fit} />
        {footer ? <p className="vc2-s">{footer}</p> : null}
        {source ? <SourceButton source={source} /> : null}
      </div>
    </details>
  );
}

/** Свёрнутый «Текст вакансии» со своими состояниями: читается, скрыт, не загрузился. */
export function TextCard(props: TextCardProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <ReadText
      key={`${props.clusterId}:${attempt}`}
      {...props}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}
