import { useState } from 'react';
import {
  cancelCandidateBillingRenewal,
  getCandidateBillingReceipts,
  getCandidateBillingSummary,
  type CandidateBillingReceipt,
  type CandidateBillingSummary,
} from '../../shell/candidateBillingApi';
import { ActionDock } from '../kit/ActionDock';
import { Dialog } from '../kit/Dialog';
import { Icon } from '../kit/Icon';
import { useIsMobile } from '../kit/useMediaQuery';
import { buildNodePath, type B640Node } from '../routes';
import { Link } from '../shell/Link';
import { useScreenChrome, useShell } from '../shell/ShellContext';
import {
  isPaidPlan,
  PAY_PARAM,
  planPrice,
  receiptLine,
  renewalLine,
  subscriptionLine,
  tierOf,
} from './billingModel';
import { CheckoutScreen } from './CheckoutScreen';
import { LIVE_CONSULTANT_PRICE, LiveConsultantRequest } from './LiveConsultant';
import { ErrorLine, SettingsPage, useLoad, type Load, SectionError } from './parts';

const TARIFFS_PATH = buildNodePath('t01');
const PAGE = 20;

interface Billing {
  readonly summary: CandidateBillingSummary;
  readonly receipts: readonly CandidateBillingReceipt[];
  readonly nextCursor: string | null;
}

async function loadBilling(): Promise<Billing> {
  const [summary, page] = await Promise.all([
    getCandidateBillingSummary(),
    getCandidateBillingReceipts({ limit: PAGE }),
  ]);
  return { summary, receipts: page.receipts, nextCursor: page.nextCursor };
}

/** Запрос по кнопке: ожидание и ошибка на месте. */
function useRequest() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, run: (action: () => Promise<void>) => void run(action) };
}

interface PartProps {
  readonly billing: Billing;
  readonly load: Load<Billing>;
}

interface ConfirmProps {
  readonly open: boolean;
  readonly line: string | null;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onConfirm: () => void;
  readonly onClose: () => void;
}

/** Подтверждение отключения; на телефоне — нижний лист g38b. */
function RenewalConfirm({ open, line, busy, failed, onConfirm, onClose }: ConfirmProps) {
  const mobile = useIsMobile();
  return (
    <Dialog
      open={open}
      title="Отключить автопродление?"
      onClose={onClose}
      className={mobile ? 'acc-sheet blx-sheet' : undefined}
    >
      <p className="c5-lead">{mobile ? `${line}.` : `${line}. Включить снова можно только новой оплатой.`}</p>
      {failed ? <ErrorLine text="Не отключилось" /> : null}
      <div className={mobile ? 'acc-sheet-acts' : 'actions'}>
        <button
          className={mobile ? 'btn is-danger' : 'btn is-primary'}
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onConfirm}
        >
          {mobile ? 'Отключить автопродление' : 'Отключить'}
        </button>
        <button className={mobile ? 'cnx-keep' : 'btn'} type="button" onClick={onClose}>
          Оставить
        </button>
      </div>
    </Dialog>
  );
}

/** Автопродление выключается с подтверждением: включить его обратно можно только новой оплатой. */
function Renewal({ billing, load }: PartProps) {
  const [asking, setAsking] = useState(false);
  const mobile = useIsMobile();
  const { busy, failed, run } = useRequest();
  const { subscription, currentPlan } = billing.summary;
  if (!subscription) return null;
  const cancel = () =>
    run(async () => {
      await cancelCandidateBillingRenewal();
      setAsking(false);
      load.retry();
    });
  const line = renewalLine(billing.summary);
  // g38p: на телефоне рядом с датой списания стоит сумма.
  const price = mobile && subscription.autoRenew && subscription.nextChargeAt
    ? planPrice(billing.summary, currentPlan)
    : null;
  return (
    <li className="set-row">
      <div className="set-l">
        <span className="set-t">Автопродление</span>
        <span className="set-v">{price ? `${line}, ${price}` : line}</span>
      </div>
      <div className="set-r">
        <span className="sw-cell">
          <input
            className="sw"
            type="checkbox"
            role="switch"
            aria-label="Автопродление"
            checked={subscription.autoRenew}
            disabled={!subscription.autoRenew}
            onChange={() => setAsking(true)}
          />
        </span>
      </div>
      <RenewalConfirm
        open={asking}
        line={renewalLine({ ...billing.summary, subscription: { ...subscription, autoRenew: false } })}
        busy={busy}
        failed={failed}
        onConfirm={cancel}
        onClose={() => setAsking(false)}
      />
    </li>
  );
}

function Subscription({ billing, load }: PartProps) {
  const { summary } = billing;
  return (
    <section className="set-group" aria-label="Подписка">
      <h2 className="set-h">Подписка</h2>
      <ul className="set-list">
        <li className="set-row">
          <div className="set-l">
            <span className="set-t">{tierOf(summary.currentPlan).name}</span>
            <span className="set-v">{subscriptionLine(summary)}</span>
          </div>
          <div className="set-r">
            <Link className="btn is-sm" to={TARIFFS_PATH}>
              Сменить тариф
            </Link>
          </div>
        </li>
        <Renewal billing={billing} load={load} />
      </ul>
    </section>
  );
}

/** Чек открывается на странице оператора: ссылка только по https. */
function receiptHref(receipt: CandidateBillingReceipt): string | null {
  try {
    const url = receipt.receiptUrl ? new URL(receipt.receiptUrl) : null;
    return url?.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function ReceiptRow({ receipt }: { readonly receipt: CandidateBillingReceipt }) {
  const line = receiptLine(receipt);
  const href = receiptHref(receipt);
  const mobile = useIsMobile();
  return (
    <li className="set-row">
      <div className="set-l">
        <span className="set-t">{line.title}</span>
        <span className="set-v">{line.value}</span>
      </div>
      {href ? (
        <div className="set-r">
          <a className="btn is-sm" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Чек: ${line.value}`}>
            {mobile ? <Icon name="receipt" /> : null}
            Чек
          </a>
        </div>
      ) : null}
    </li>
  );
}

/** «Платежи и чеки»: по 20, «Показать ещё»; платежей нет — одна строка, у Free ещё путь к тарифам (T3f). */
function Receipts({ billing, load }: PartProps) {
  const { busy, failed, run } = useRequest();
  const mobile = useIsMobile();
  const more = () =>
    run(async () => {
      if (!billing.nextCursor) return;
      const page = await getCandidateBillingReceipts({ cursor: billing.nextCursor, limit: PAGE });
      load.update((current) => ({
        ...current,
        receipts: [...current.receipts, ...page.receipts],
        nextCursor: page.nextCursor,
      }));
    });
  return (
    <section className="set-group" aria-label="Платежи и чеки">
      <h2 className="set-h">Платежи и чеки</h2>
      <ul className="set-list">
        {billing.receipts.map((receipt) => (
          <ReceiptRow key={receipt.invoiceId} receipt={receipt} />
        ))}
        {billing.receipts.length === 0 ? (
          <li className="set-row blx-none">
            <div className="set-l">
              <span className="set-t">Платежей нет</span>
            </div>
            {billing.summary.currentPlan === 'free' && !mobile ? (
              <div className="set-r">
                <Link className="btn is-sm" to={TARIFFS_PATH}>
                  Выбрать тариф
                </Link>
              </div>
            ) : null}
          </li>
        ) : null}
        {failed ? (
          <li className="set-foot">
            <ErrorLine text="Платежи не загрузились" onRetry={more} />
          </li>
        ) : null}
        {billing.nextCursor && !failed ? (
          <li className="set-foot">
            <button className="btn is-sm" type="button" disabled={busy} aria-busy={busy || undefined} onClick={more}>
              Показать ещё
            </button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

function LiveConsultantRow() {
  const mobile = useIsMobile();
  const [price, unit] = LIVE_CONSULTANT_PRICE.split(/\s+в\s+/u);
  return (
    <section className="set-group blx-live" aria-label="Живой консультант">
      <ul className="set-list">
        <li className="set-row">
          <div className="set-l">
            <span className="set-t">Живой консультант</span>
            <span className="set-v">
              {mobile ? (
                <>
                  {price} <small>в {unit}</small>
                </>
              ) : (
                LIVE_CONSULTANT_PRICE
              )}
            </span>
          </div>
          <div className="set-r">
            <LiveConsultantRequest />
          </div>
        </li>
      </ul>
    </section>
  );
}

/** g38 на телефоне: у Free без платежей путь к тарифам — главная кнопка над навигацией. */
function TariffDock() {
  return (
    <ActionDock
      primary={
        <Link className="btn is-primary" to={TARIFFS_PATH}>
          Выбрать тариф
        </Link>
      }
    />
  );
}

/** Блоки готового экрана. На телефоне у Free консультанта нет (g38): заявка есть в «Тарифах». */
function Ready({ billing, load }: PartProps) {
  const mobile = useIsMobile();
  const free = billing.summary.currentPlan === 'free';
  return (
    <>
      <Subscription billing={billing} load={load} />
      <Receipts billing={billing} load={load} />
      {mobile && free ? null : <LiveConsultantRow />}
      {mobile && free && billing.receipts.length === 0 ? <TariffDock /> : null}
    </>
  );
}

/** t03 «Подписка и оплата»; с параметром `?pay=<тариф>` — подтверждение перед оплатой (T3b). */
export function BillingScreen({ node }: { readonly node: B640Node }) {
  const { search } = useShell();
  const load = useLoad(loadBilling);
  const mobile = useIsMobile();
  // g38: на телефоне шапка называет раздел полностью.
  useScreenChrome({ title: mobile ? 'Подписка и оплата' : undefined });
  const pay = new URLSearchParams(search).get(PAY_PARAM);
  if (isPaidPlan(pay) && load.state === 'ready') {
    return <CheckoutScreen node={node} summary={load.data.summary} planId={pay} onPaid={load.retry} />;
  }
  return (
    <SettingsPage node={node} heading="Подписка и оплата" busy={load.state === 'loading'}>
      {load.state === 'error' ? <SectionError text="Раздел не загрузился" onRetry={load.retry} /> : null}
      {load.state === 'ready' ? <Ready billing={load.data} load={load} /> : null}
    </SettingsPage>
  );
}
