import { useEffect, useState } from 'react';
import type { B640ApplicationQuota } from '../../../../../../shared/b640Vacancies';
import { Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { getApplicationQuota } from '../../b640Api';
import { quotaView, type QuotaView } from './quotaView';

/** Остаток откликов; сбой чтения или тариф без лимита — `null`. */
export function useQuotaView(): QuotaView | null {
  const [quota, setQuota] = useState<B640ApplicationQuota | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getApplicationQuota(controller.signal).then(setQuota, () => setQuota(null));
    return () => controller.abort();
  }, []);
  return quotaView(quota);
}

/** Строка остатка или «закончились» под способами отклика. */
export function Quota({ view }: { readonly view: QuotaView | null }) {
  if (!view) return null;
  const tariffs = buildNodePath('t01');
  if (view.kind === 'left') {
    return (
      <p className="vc2-quota">
        {view.text} · <Link to={tariffs}>Тарифы</Link>
      </p>
    );
  }
  return (
    <div className="vc2-out">
      <p>
        <b>{view.title}</b>
        {view.text}
      </p>
      <Link className="btn vc2-line" to={tariffs}>
        Тарифы
      </Link>
    </div>
  );
}
