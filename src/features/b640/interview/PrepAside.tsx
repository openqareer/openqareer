import { Fragment, useEffect, useRef } from 'react';
import { useNarrowScreen } from '../career/useNarrowScreen';
import { Button, Dialog, Icon, useToast } from '../kit';
import type { CompanyFacts } from './model/companyFacts';
import { memoText, type Memo } from './model/memoModel';

/** «Что известно о компании»: только данные платформы; новостей до B391 нет. */
export function CompanyAbout({ facts }: { readonly facts: CompanyFacts }) {
  return (
    <section className="mod" aria-labelledby="co-title">
      <div className="lead-head">
        <h3 className="mod-title" id="co-title">
          Что известно о компании
        </h3>
      </div>
      {facts.rows.length > 0 ? (
        <dl className="kv">
          {facts.rows.map((row) => (
            <Fragment key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </Fragment>
          ))}
        </dl>
      ) : (
        <p className="row-sub">О компании на платформе пока нет данных.</p>
      )}
    </section>
  );
}

function MemoBody({ memo }: { readonly memo: Memo }) {
  return (
    <div className="memo">
      {memo.meta.length > 0 ? <p className="row-sub">{memo.meta.join(' · ')}</p> : null}
      {memo.sections.map((section) => (
        <section key={section.title} aria-label={section.title}>
          <h4 className="mod-title">{section.title}</h4>
          <ul className="rows">
            {section.items.map((item) => (
              <li className="row" key={item.title}>
                <div>
                  <div className="row-title">{item.title}</div>
                  {item.text ? <div className="row-sub">{item.text}</div> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function useMemoCopy(memo: Memo) {
  const toast = useToast();
  return async () => {
    const copied = await copyText(memoText(memo));
    toast.show({ text: copied ? 'Памятка скопирована' : 'Не удалось скопировать' });
  };
}

/** 390 (макет g24, «Памятка»): лист открывается карточкой в потоке, а не окном. */
export function MemoCard({ memo }: { readonly memo: Memo }) {
  const copy = useMemoCopy(memo);
  const card = useRef<HTMLElement>(null);
  // Карточка ниже списка вопросов: без прокрутки нажатие выглядит пустым.
  useEffect(() => card.current?.scrollIntoView?.({ block: 'start' }), []);
  return (
    <section ref={card} className="mod iv-memo" aria-labelledby="memo-title">
      <h3 className="mod-title iv-memo-title" id="memo-title">
        Памятка к интервью
      </h3>
      <MemoBody memo={{ ...memo, meta: [memo.title, ...memo.meta] }} />
      <div className="actions">
        <Button onClick={() => void copy()}>
          <Icon name="copy" />
          Скопировать
        </Button>
      </div>
    </section>
  );
}

/** «Памятка к интервью»: всё подготовленное одним листом, копируется текстом. */
export function MemoLink(props: {
  readonly memo: Memo;
  readonly open: boolean;
  readonly onOpen: (open: boolean) => void;
}) {
  const { memo, open } = props;
  const narrow = useNarrowScreen();
  const copy = useMemoCopy(memo);
  return (
    <>
      <button
        className="row-act ib-link"
        type="button"
        aria-expanded={narrow ? open : undefined}
        onClick={() => props.onOpen(narrow ? !open : true)}
      >
        <Icon name="file" />
        Памятка к интервью
      </button>
      {narrow ? null : (
        <Dialog
          open={open}
          onClose={() => props.onOpen(false)}
          title={memo.title}
          footer={
            <Button variant="primary" onClick={() => void copy()}>
              <Icon name="copy" />
              Скопировать
            </Button>
          }
        >
          <MemoBody memo={memo} />
        </Dialog>
      )}
    </>
  );
}
