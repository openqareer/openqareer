import { Link } from '../kit';
import { buildNodePath, type B640Node } from '../routes';
import { BlockError, BlockSkeleton } from '../today/parts';
import { useLoad } from '../today/useLoad';
import { pageAttrs } from './careerPaths';
import { ProfessionDesk } from './ProfessionDesk';
import { ProfessionMobile } from './ProfessionMobile';
import { useNarrowScreen } from './useNarrowScreen';
import { ProfessionMoney } from './ProfessionMoney';
import { loadProfession, type ProfessionData, type ProfessionPath } from './professionPathApi';
import { bridgeRole, professionTexts } from './professionPathModel';

type Ready = Extract<ProfessionPath, { state: 'ready' }>;

const choosePath = `${buildNodePath('s02')}?status=changing_profession`;
function Responses({ path }: { readonly path: Ready }) {
  const texts = professionTexts(path.target, path.forms);
  return (
    <section className="card cr-card" aria-labelledby="resp-title">
      <div className="cr-sec-h">
        <h2 id="resp-title" className="s11-resp-t">
          {texts.responses}
        </h2>
      </div>
      <p className="cr-sum s11-resp-n">
        Отправлено <span className="num">{path.responses.sent}</span>, приглашений{' '}
        <span className="num">{path.responses.invited}</span>
      </p>
      <div className="cr-form-act">
        <Link className="btn is-quiet" to={buildNodePath('o01')}>
          Открыть отклики
        </Link>
      </div>
    </section>
  );
}

function EmptyLead({ title, line }: { readonly title: string; readonly line?: string }) {
  return (
    <section className="card cr-card cr-next" aria-labelledby="path-title">
      <h2 className="cr-h-xl" id="path-title">
        {title}
      </h2>
      {line ? <p className="cr-sum">{line}</p> : null}
      <div className="cr-form-act">
        <Link className="btn is-primary is-lg" to={choosePath}>
          {line ? 'Сменить профессию' : 'Выбрать профессию'}
        </Link>
      </div>
    </section>
  );
}

function PathBody({ data, retry }: { readonly data: ProfessionData; readonly retry: () => void }) {
  const narrow = useNarrowScreen();
  const { path } = data;
  if (path.state === 'no_target') return <EmptyLead title="Какую профессию вы осваиваете?" />;
  if (path.state === 'source_unavailable')
    return <BlockError text="Не удалось прочитать вакансии профессии." onRetry={retry} />;
  if (path.state === 'too_few')
    return (
      <EmptyLead
        title={professionTexts(path.target, path.forms).path}
        line={`По профессии мало вакансий для разбора: ${path.sampleSize} из ${path.threshold}.`}
      />
    );
  return (
    <>
      {narrow ? <ProfessionMobile path={path} data={data} /> : null}
      <ProfessionDesk path={path} data={data} />
      <div className="cr-two cr-top">
        <ProfessionMoney
          wage={path.wage}
          current={data.currentIncome}
          answer={path.lowerIncome}
          bridge={data.roles ? bridgeRole(data.roles.rows, path.target, path.requirements) : null}
          target={path.target}
        />
        <Responses path={path} />
      </div>
    </>
  );
}

/** S11 «Карьера» при «Меняю профессию»: путь в профессию и доход при переходе. */
export function ProfessionScreen({
  node,
  state,
}: {
  readonly node: B640Node;
  readonly state?: string;
}) {
  const load = useLoad(loadProfession);
  return (
    <div className="page cr-page" {...pageAttrs(node, state)}>
      {load.state === 'loading' ? (
        <BlockSkeleton label="Собираем путь в профессию" rows={4} />
      ) : load.state === 'error' ? (
        <BlockError text="Не удалось загрузить путь в профессию." onRetry={load.retry} />
      ) : (
        <PathBody data={load.data} retry={load.retry} />
      )}
    </div>
  );
}
