import { useEffect } from 'react';
import { Link } from '../../../kit';
import { buildNodePath } from '../../../routes';
import { rememberClusters } from '../../../shell/vacancyNames';
import { appliedOn } from '../../vacancyLinks';
import { isoRowDate } from '../../format';
import type { CardData } from '../useCardData';
import { useSave } from '../useSave';
import { useVacancyFit } from '../useVacancyFit';
import { sourceLinkOf, type ApplyWay, type ComposeAction } from '../waysModel';
import { BackLink } from './BackLink';
import { CompanyCard } from './CompanyCard';
import { FitCard } from './FitCard';
import { HeadCard } from './HeadCard';
import { MoneyCard } from './MoneyCard';
import { useQuotaView } from './Quota';
import { scopeRiskText } from './scopeRisk';
import { ErrorRow, Notice, Skeleton } from './parts';
import { TextCard } from './TextCard';
import { deskWays } from './waysView';
import './desktop.css';

type LoadedItem = NonNullable<CardData['item']>;

function footerOf(item: LoadedItem, data: CardData): string {
  const date = isoRowDate(item.cluster.firstObservedAt);
  const { recruiter } = data;
  const person = recruiter
    ? [recruiter.fullName, recruiter.roleTitle.toLocaleLowerCase('ru')].filter(Boolean).join(', ')
    : '';
  return [date ? `Опубликована ${date}` : '', person].filter(Boolean).join(' · ');
}

/** Площадка вакансии для ссылки под текстом: она нужна и когда есть кнопка отклика. */
function sourceOf(item: LoadedItem) {
  return sourceLinkOf(item.cluster, []);
}

export interface DesktopCardProps {
  readonly vacancyId: string;
  readonly item: LoadedItem;
  readonly data: CardData;
  readonly ways: readonly ApplyWay[];
  readonly companyPath: string | null;
  readonly onCompose: (action: ComposeAction) => void;
}

/** Способы отклика карточки и остаток откликов, от которого они зависят. */
function useDeskRows(item: LoadedItem, data: CardData, ways: readonly ApplyWay[]) {
  const quota = useQuotaView();
  const application = data.links.byCluster.get(item.cluster.id);
  const hh = {
    letterReady: application?.materials?.coverLetter === true,
    resumeTitle: data.hhResumeTitle,
    resumeFit: data.hhResumeFit,
  };
  return { quota, application, rows: deskWays(ways, hh, quota?.kind === 'out') };
}

/** Карточка вакансии на широком экране по макету v2 `vacancy.html` (g16). */
export function DesktopCard({
  vacancyId,
  item,
  data,
  ways,
  companyPath,
  onCompose,
}: DesktopCardProps) {
  useEffect(() => rememberClusters([item]), [item]);
  const fit = useVacancyFit(vacancyId);
  const save = useSave(item, data.links);
  const { quota, application, rows } = useDeskRows(item, data, ways);
  return (
    <>
      <BackLink />
      <div className="vc2-grid">
        <div className="vc2-col">
          <HeadCard
            item={item}
            vacancyId={vacancyId}
            companyPath={companyPath}
            ways={rows}
            quota={quota}
            save={save}
            applied={appliedOn(application) ? application : undefined}
            risk={scopeRiskText(item.cluster.remoteScope)}
            onCompose={onCompose}
          />
          {fit.view?.textHidden ? null : <FitCard fit={fit} vacancyId={vacancyId} />}
          <TextCard
            clusterId={vacancyId}
            fit={fit.view}
            source={sourceOf(item)}
            footer={footerOf(item, data)}
          />
        </div>
        <div className="vc2-col">
          <MoneyCard vacancyId={vacancyId} item={item} data={data} />
          <CompanyCard item={item} data={data} companyPath={companyPath} />
        </div>
      </div>
    </>
  );
}

function closedText(closedAt: string | undefined): string {
  const day = closedAt ? isoRowDate(closedAt) : '';
  return `Работодатель снял её${day ? ` ${day}` : ''}. Похожие есть в подборке.`;
}

/** Вакансии на экране ещё нет: загрузка, сбой, снята или не найдена. */
export function DesktopNotice({ data }: { readonly data: CardData }) {
  const back = (
    <Link className="btn vc2-line" to={buildNodePath('s07')}>
      Смотреть вакансии
    </Link>
  );
  return (
    <>
      <BackLink />
      <div className="vc2-grid">
        <div className="vc2-col">
          {data.load === 'loading' ? (
            <Skeleton label="Загружаем вакансию" />
          ) : data.load === 'failed' ? (
            <section className="vc2-card">
              <ErrorRow text="Не удалось загрузить вакансию." onRetry={data.reload} />
            </section>
          ) : data.load === 'closed' ? (
            <Notice title="Вакансия закрыта" text={closedText(data.closedAt)}>
              {back}
            </Notice>
          ) : (
            <Notice title="Вакансия не найдена" text="Похожие есть в подборке.">
              {back}
            </Notice>
          )}
        </div>
      </div>
    </>
  );
}
