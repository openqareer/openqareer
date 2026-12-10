import { Fragment } from 'react';
import type { ResumeDraft } from '../../resume/resumeTypes';
import { Link } from '../kit';
import { buildNodePath } from '../routes';
import {
  achievementGroups,
  missingAchievementKinds,
  type AchievementGroup,
} from './achievementsModel';
import { languageRow, recordRows, type LanguageRow, type RecordRow } from './profileModel';
import { LanguageList, ProfileSection, RecordList, SkillChips } from './ProfileSections';

/** Пустой раздел: «Не указано» и «Добавить» вместо пропуска раздела (B645 s01). */
function EmptyRecords() {
  return (
    <p className="rec">
      <span className="rec-text dim">Не указано</span>
      <Link className="row-act" to={buildNodePath('p04')}>
        Добавить
      </Link>
    </p>
  );
}

interface GroupSectionProps {
  readonly id: string;
  readonly title: string;
  readonly groups: readonly AchievementGroup[];
}

/** Раздел из групп с подзаголовками («Награды», «Публикации и выступления»). */
function GroupSection({ id, title, groups }: GroupSectionProps) {
  const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
  return (
    <ProfileSection id={id} title={title} count={total > 0 ? String(total) : undefined}>
      {groups.map((group) => (
        <Fragment key={group.sub}>
          <h3 className="psec-sub">{group.sub}</h3>
          {group.rows.length > 0 ? <RecordList rows={group.rows} /> : <EmptyRecords />}
        </Fragment>
      ))}
    </ProfileSection>
  );
}

/** «Ещё можно добавить: Патенты, Волонтёрство» — виды записей, которых нет. */
function AddMore({ kinds }: { readonly kinds: readonly string[] }) {
  if (kinds.length === 0) return null;
  return (
    <p className="psec-addmore">
      Ещё можно добавить:{' '}
      {kinds.map((kind) => (
        <Link className="row-act" to={buildNodePath('p04')} key={kind}>
          {kind}
        </Link>
      ))}
    </p>
  );
}

interface RecordSectionProps {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly RecordRow[];
  /** Пустой раздел показывать с «Добавить», а не прятать. */
  readonly always?: boolean;
}

/** Раздел-список; без записей раздела нет, кроме разделов `always`. */
function RecordSection({ id, title, rows, always = false }: RecordSectionProps) {
  if (rows.length === 0 && !always) return null;
  return (
    <ProfileSection id={id} title={title} count={rows.length > 0 ? String(rows.length) : undefined}>
      {rows.length > 0 ? <RecordList rows={rows} /> : <EmptyRecords />}
    </ProfileSection>
  );
}

interface ListsProps {
  readonly draft: ResumeDraft;
  /** 390 (макет G8): все разделы свёрнуты в ячейки, навыки — своей карточкой выше. */
  readonly compact?: boolean;
}

/** Разделы профиля под опытом. */
export function ProfileLists({ draft, compact = false }: ListsProps) {
  const rows = recordRows(draft);
  const extras = achievementGroups(draft);
  const about = draft.candidate.about?.trim();
  const skills = (draft.skills ?? []).map((skill) => skill.name.trim()).filter(Boolean);
  const languages = draft.languages
    .map(languageRow)
    .filter((row): row is LanguageRow => row !== null);
  return (
    <>
      {about ? (
        <ProfileSection id="sec-about" title="О себе" open={!compact}>
          <p className="prec-about">{about}</p>
        </ProfileSection>
      ) : null}
      <RecordSection id="sec-education" title="Образование" rows={rows.education} />
      <RecordSection id="sec-courses" title="Курсы и сертификаты" rows={rows.courses} />
      {compact ? null : (
        <ProfileSection
          id="sec-skills"
          title="Навыки"
          open
          count={skills.length > 0 ? String(skills.length) : undefined}
        >
          <SkillChips names={skills} />
        </ProfileSection>
      )}
      {languages.length > 0 ? (
        <ProfileSection
          id="sec-languages"
          title="Языки"
          open={!compact}
          count={String(languages.length)}
        >
          <LanguageList rows={languages} />
        </ProfileSection>
      ) : null}
      <RecordSection id="sec-projects" title="Проекты" rows={rows.projects} />
      <RecordSection id="sec-recs" title="Рекомендации" rows={rows.recommendations} always />
      <GroupSection id="sec-awards" title="Награды и публикации" groups={extras.awards} />
      <GroupSection id="sec-orgs" title="Организации и волонтёрство" groups={extras.orgs} />
      {/* Макет 390 строки «Ещё можно добавить» не рисует: виды записей добавляются с экрана «Откуда опыт». */}
      {compact ? null : <AddMore kinds={missingAchievementKinds(draft)} />}
    </>
  );
}
