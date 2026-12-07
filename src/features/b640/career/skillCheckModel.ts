import { criterionLabel } from '../../skills/roleSkillLabels';
import type {
  RoleSkillAssessmentRun,
  RoleSkillEvaluation,
  RoleSkillGrade,
} from '../../../../server/domain/roleSkillAssessment';
import { buildNodePath } from '../routes';

type RunCase = RoleSkillAssessmentRun['cases'][number];

const totalQuestions = (run: RoleSkillAssessmentRun): number =>
  run.dialogueQuestions.length + run.cases.length;

export interface QuestionPosition {
  readonly label: string;
  readonly number: number;
  readonly total: number;
}

/** Разговор о роли и кейсы идут одним рядом вопросов. */
export function dialoguePosition(run: RoleSkillAssessmentRun): QuestionPosition {
  return {
    label: 'О вашем опыте',
    number: run.currentDialogueIndex + 1,
    total: totalQuestions(run),
  };
}

export function casePosition(run: RoleSkillAssessmentRun, record: RunCase): QuestionPosition {
  const index = run.cases.findIndex((item) => item.assessmentCase.id === record.assessmentCase.id);
  return {
    label: record.assessmentCase.skillName,
    number: run.dialogueQuestions.length + Math.max(index, 0) + 1,
    total: totalQuestions(run),
  };
}

const eyebrow = ({ label, number, total }: QuestionPosition): string =>
  `${label} · вопрос ${number} из ${total}`;

export const dialogueEyebrow = (run: RoleSkillAssessmentRun): string =>
  eyebrow(dialoguePosition(run));

export const caseEyebrow = (run: RoleSkillAssessmentRun, record: RunCase): string =>
  eyebrow(casePosition(run, record));

function points(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'пункт';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'пункта';
  return 'пунктов';
}

/** Заголовок итога кейса: сколько пунктов ответ раскрыл. */
export function resultTitle(evaluation: Pick<RoleSkillEvaluation, 'criteria'>): string {
  const total = evaluation.criteria.length;
  const done = evaluation.criteria.filter((item) => item.grade === 'confirmed').length;
  if (done === total) return `Раскрыты все ${total} ${points(total)}`;
  if (done === 0) return 'Пункты не раскрыты';
  return `${done === 1 ? 'Раскрыт' : 'Раскрыто'} ${done} ${points(done)} из ${total}`;
}

/** Заголовок результата на 1440: засчитанный ответ называется засчитанным. */
export function acceptedTitle(evaluation: Pick<RoleSkillEvaluation, 'criteria' | 'grade'>): string {
  if (evaluation.grade === 'not_confirmed') return resultTitle(evaluation);
  const done = evaluation.criteria.filter((item) => item.grade === 'confirmed').length;
  return `Ответ засчитан: ${done} ${points(done)} из ${evaluation.criteria.length}`;
}

/** «Подтверждено 4 навыка из 6». */
export function confirmedTitle(confirmed: number, total: number): string {
  const mod10 = confirmed % 10;
  const mod100 = confirmed % 100;
  const few = mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14);
  const noun = mod10 === 1 && mod100 !== 11 ? 'навык' : few ? 'навыка' : 'навыков';
  return `Подтверждено ${confirmed} ${noun} из ${total}`;
}

export interface GradeTag {
  readonly tone: 'ok' | 'part' | 'miss';
  readonly text: string;
}

const GRADE_TAG: Readonly<Record<RoleSkillGrade, GradeTag>> = {
  confirmed: { tone: 'ok', text: 'раскрыто' },
  partial: { tone: 'part', text: 'частично' },
  not_confirmed: { tone: 'miss', text: 'не раскрыто' },
};

export const gradeTag = (grade: RoleSkillGrade): GradeTag => GRADE_TAG[grade];

/** Что запишется в профиль после кейса; неподтверждённый навык в профиль не идёт. */
export function profileLine(skill: string, grade: RoleSkillGrade): string | null {
  if (grade === 'not_confirmed') return null;
  const mark = grade === 'confirmed' ? 'подтверждено кейсом' : 'частично подтверждено кейсом';
  return `В профиль попадёт: «${skill} — ${mark}». Верно?`;
}

export interface SkillRow {
  readonly id: string;
  readonly name: string;
  readonly earned: boolean;
  readonly sub: string | null;
}

export function runSkillRows(run: RoleSkillAssessmentRun): readonly SkillRow[] {
  const current = run.status === 'cases' ? run.cases[run.currentCaseIndex] : undefined;
  return run.skills.map((skill) => ({
    id: skill.id,
    name: skill.name,
    earned: skill.grade === 'confirmed',
    sub:
      current && skill.caseId === current.assessmentCase.id
        ? `Идёт сейчас · ${caseEyebrow(run, current).split('вопрос ')[1]}`
        : null,
  }));
}

/** Путь C04; роль — та, что нажата в «Карьере». */
export function skillCheckPath(role?: string): string {
  const path = buildNodePath('c04');
  return role ? `${path}?role=${encodeURIComponent(role)}` : path;
}

/** Три пункта оценки кейса — `CASE_CRITERIA` на сервере, подписи из прежнего экрана навыков. */
export const CASE_CRITERIA_LABELS: readonly string[] = ['context', 'actions', 'verification'].map(
  criterionLabel,
);

export interface DoneSkillRow {
  readonly id: string;
  readonly name: string;
  readonly earned: boolean;
  readonly sub: string;
  /** Кейс, который можно пройти сейчас: уже отвеченный или очередной. */
  readonly checkCaseId: string | null;
}

const dayMonth = (iso: string): string =>
  new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

function notEarnedText(record: RunCase | undefined): string {
  if (!record?.evaluation) return 'Не проверяли';
  const missed = record.evaluation.criteria.find((item) => item.grade !== 'confirmed');
  if (!missed) return 'Не подтверждено';
  const [first = '', ...rest] = missed.explanation.replace(/\.$/u, '');
  return `Не подтверждено: ${first.toLocaleLowerCase('ru')}${rest.join('')}`;
}

/** Строки «Итога»: у подтверждённого — день проверки, у остальных — почему и «Проверить». */
export function doneSkillRows(run: RoleSkillAssessmentRun): readonly DoneSkillRow[] {
  return run.skills.map((skill) => {
    const index = run.cases.findIndex((item) => item.assessmentCase.id === skill.caseId);
    const earned = skill.grade === 'confirmed';
    return {
      id: skill.id,
      name: skill.name,
      earned,
      sub: earned ? dayMonth(run.completedAt ?? run.updatedAt) : notEarnedText(run.cases[index]),
      checkCaseId:
        !earned && index >= 0 && index <= run.currentCaseIndex ? (skill.caseId ?? null) : null,
    };
  });
}
