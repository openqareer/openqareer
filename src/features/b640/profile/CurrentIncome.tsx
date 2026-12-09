import { useIsMobile } from '../kit';
import { useLoad } from '../today/useLoad';
import { IncomeRows } from './IncomeRows';
import { getIncome } from './profileExtrasApi';

function MobileIncome() {
  const income = useLoad(getIncome);
  if (income.state !== 'ready') return null;
  return (
    <dl className="job-kv">
      <IncomeRows initial={income.data} />
    </dl>
  );
}

/** «Доход сейчас» на 390 — в правке нынешнего места: на обзоре по макету B821 его нет. */
export function CurrentIncome() {
  return useIsMobile() ? <MobileIncome /> : null;
}
