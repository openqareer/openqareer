import { useState } from 'react';
import { getConnections, type CandidateConnection } from '../../coach/coachApi';
import type { ResumeDraft, ResumeStudioView } from '../../resume/resumeTypes';
import { Icon } from '../kit';
import { buildNodePath } from '../routes';
import { CONSULTANT_PATH } from '../shell/navigation';
import { BlockError } from '../today/parts';
import { useLoad, type Load } from '../today/useLoad';
import { importedDay } from './importedDay';
import { Cell, MobileGroup, MoreCell } from './MobileCells';
import { loadVersions, type ProfileTerms } from './profileAsideApi';
import { versionDate } from './profileAsideModel';
import { foldList, MOBILE_SHOWN } from './profileMobileModel';
import { headLine, languagesLine } from './profileModel';
import { ProfileLists } from './ProfileLists';
import { RoleResumeActions } from './RoleResumeActions';
import { ResumeMeta } from './RoleResumeMeta';

interface ReadyProps {
  readonly draft: ResumeDraft;
  readonly terms: Load<ProfileTerms>;
}

/** «Готовые резюме»: по резюме на роль поиска, открыть и скачать значками. */
function ReadyResumes({ draft, terms }: ReadyProps) {
  const roles = terms.state === 'ready' ? terms.data.roles : [];
  const titles = roles.length > 0 ? roles : [headLine(draft) || 'Резюме'];
  const languages = languagesLine(draft);
  const [open, setOpen] = useState(false);
  const { shown, rest } = foldList(titles, open);
  return (
    <MobileGroup title="Готовые резюме">
      <ul className="pf-m-list">
        {shown.map((title) => (
          <li className="pf-m-cell is-doc" key={title}>
            <Icon name="file" className="pf-m-ci" />
            <span className="pf-m-ct">
              <b>{title}</b>
              <ResumeMeta title={title} languages={languages} as="small" />
            </span>
            <RoleResumeActions title={title} openIcon="eye" />
          </li>
        ))}
        {rest > 0 ? <MoreCell count={rest} onClick={() => setOpen(true)} /> : null}
        <Cell to={CONSULTANT_PATH} title="Улучшить с ИИ-консультантом" icon="sparkle" />
      </ul>
    </MobileGroup>
  );
}

function VacancyResumes() {
  const versions = useLoad(loadVersions);
  if (versions.state === 'loading') return null;
  if (versions.state === 'error') {
    return <BlockError text="Резюме под вакансии не загрузились" onRetry={versions.retry} />;
  }
  const { total, items } = versions.data;
  if (total === 0) return null;
  const shown = items.slice(0, MOBILE_SHOWN);
  const rest = total - shown.length;
  return (
    <MobileGroup title={`Под вакансии · ${total}`}>
      <ul className="pf-m-list">
        {shown.map((item) => (
          <Cell
            key={item.id}
            to={buildNodePath('o01')}
            title={item.title}
            sub={versionDate(item.updatedAt)}
          />
        ))}
        {rest > 0 ? <Cell to={buildNodePath('o01')} title={`Ещё ${rest}`} /> : null}
      </ul>
    </MobileGroup>
  );
}

const readConnections = (): Promise<CandidateConnection[]> => getConnections();

/** «Откуда опыт»: площадки и файл; прочитанное помечено, остальное открывается. */
function Sources({ view }: { readonly view: ResumeStudioView }) {
  const load = useLoad(readConnections);
  const connections = load.state === 'ready' ? load.data : [];
  const hh = importedDay(connections, 'hh') !== undefined;
  const linkedin = importedDay(connections, 'linkedin') !== undefined;
  return (
    <MobileGroup title="Откуда опыт">
      <ul className="pf-m-list">
        <Cell
          to={buildNodePath('a11')}
          title="hh.ru"
          value={hh ? 'перенесено' : null}
          chevron={!hh}
        />
        <Cell
          to={buildNodePath(view.reader ? 'p06' : 'p04')}
          title="Файл резюме"
          value={view.reader ? 'прочитан' : null}
          label={view.reader ? 'Файл резюме прочитан: как мы прочитали' : undefined}
        />
        <Cell
          to={buildNodePath('a03')}
          title="LinkedIn"
          value={linkedin ? 'перенесено' : null}
          chevron={!linkedin}
        />
      </ul>
    </MobileGroup>
  );
}

export function MobileResumes({
  view,
  draft,
  terms,
}: ReadyProps & { readonly view: ResumeStudioView }) {
  return (
    <>
      <ReadyResumes draft={draft} terms={terms} />
      <VacancyResumes />
      <MobileGroup title="Остальное в резюме">
        <div className="pf-m-folds">
          <ProfileLists draft={draft} compact />
        </div>
      </MobileGroup>
      <Sources view={view} />
    </>
  );
}
