import type { ReactNode } from 'react';
import type { FootprintRiskItem } from '../../../../shared/footprintRisk';
import { Button, Link } from '../kit';
import { buildNodePath } from '../routes';
import { levelTag } from './footprintModel';
import { removalDock } from './removalModel';

const STEPS = [
  'Отправьте письмо сайту',
  'Отметьте здесь, что письмо ушло',
  'Проверьте здесь, исчезла ли страница',
];

export interface MobileFindingProps {
  readonly item: FootprintRiskItem;
  /** «Находка 1 из 5». */
  readonly position: string;
  readonly facts: ReactNode;
  readonly quiet: ReactNode;
  readonly letter: string;
  readonly external: ReactNode;
  readonly dock: ReactNode;
  readonly next: FootprintRiskItem | undefined;
  readonly nextPosition: string;
  readonly onCopy: () => void;
}

function LetterCard({ letter, external }: Pick<MobileFindingProps, 'letter' | 'external'>) {
  return (
    <section className="mod" aria-labelledby="fp-m-letter">
      <h3 className="mod-title" id="fp-m-letter">
        Письмо сайту об удалении
      </h3>
      <p className="fp-m-note">Отправьте его со своей почты.</p>
      <blockquote className="fp-letter" id="fp-letter">
        <p>{letter}</p>
      </blockquote>
      <p className="fp-m-note">Другие способы</p>
      {external}
    </section>
  );
}

function StepsCard({ current, dock }: { readonly current: number; readonly dock: ReactNode }) {
  return (
    <section className="mod" aria-labelledby="fp-m-steps">
      <h3 className="mod-title" id="fp-m-steps">
        Что дальше
      </h3>
      <ol className="fp-m-steps">
        {STEPS.map((step, index) => (
          <li key={step} aria-current={index === current ? 'step' : undefined}>
            {step}
          </li>
        ))}
      </ol>
      {dock}
    </section>
  );
}

function NextCard({
  next,
  position,
}: {
  readonly next: FootprintRiskItem;
  readonly position: string;
}) {
  return (
    <section className="mod" aria-labelledby="fp-m-next">
      <h3 className="mod-title" id="fp-m-next">
        Следующая находка
      </h3>
      <p className="fp-m-note">{[next.title, next.levelLabel].filter(Boolean).join(' · ')}</p>
      <Link className="fp-m-open" to={buildNodePath('f03b', { findingId: next.id })}>
        {`Открыть находку ${position}`}
      </Link>
    </section>
  );
}

/** B842: находка на 390 по макету B821 (profile-finding): карточки и «Скопировать письмо» внизу. */
export function MobileFinding(props: MobileFindingProps) {
  const { item, next } = props;
  return (
    <>
      <section className="lead" aria-labelledby="pf-t">
        <p className="fp-m-top">
          <span className="lead-sub">{props.position}</span>
          {item.levelLabel ? <span className={levelTag(item.level)}>{item.levelLabel}</span> : null}
        </p>
        <h2 className="lead-title is-long" id="pf-t">
          {item.title}
        </h2>
        {props.facts}
        {item.url ? (
          <a className="fp-m-open" href={item.url} rel="noopener noreferrer" target="_blank">
            Открыть страницу
          </a>
        ) : null}
        {props.quiet}
      </section>
      <LetterCard letter={props.letter} external={props.external} />
      <StepsCard current={removalDock(item) === 'request' ? 0 : 2} dock={props.dock} />
      {next ? <NextCard next={next} position={props.nextPosition} /> : null}
      <div className="fp-m-pin">
        <Button variant="primary" icon="copy" onClick={props.onCopy}>
          Скопировать письмо
        </Button>
      </div>
    </>
  );
}
