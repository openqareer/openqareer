/**
 * Подсказка «какой факт опыта подтверждает требование вакансии» — единственный служебный ход консультанта.
 * Текст строит этот шаблон: сервер признаёт ход служебным, только если сообщение ему соответствует, поэтому
 * свободный текст под видом служебного хода диалоговую квоту не обходит.
 */
const MAX_TITLE = 200;
const MAX_REQUIREMENT = 500;

const TAIL = [
  'Проверь только подтверждённые факты в блоке «Опыт».',
  'Если существующий факт прямо подтверждает требование, подготовь resume.revise для этого факта.',
  'Укажи experienceId и memoryId именно из resumeContext.bulletMemoryIds, добавь memory:<id> в evidenceRefs.',
  'Не придумывай опыт, навыки, метрики или результаты. Если подтверждения нет, не предлагай правку.',
].join(' ');

const clip = (value: string, limit: number) => value.replace(/[«»]/gu, '"').slice(0, limit);

export function buildRequirementPrompt(vacancyTitle: string, requirement: string): string {
  return `Для вакансии «${clip(vacancyTitle, MAX_TITLE)}» отсутствует требование: «${clip(requirement, MAX_REQUIREMENT)}». ${TAIL}`;
}

const HEAD = /^Для вакансии «([^«»]*)» отсутствует требование: «([^«»]*)»\. /u;

export function isRequirementPrompt(content: string): boolean {
  const head = HEAD.exec(content);
  if (!head) return false;
  const [matched, title = '', requirement = ''] = head;
  return (
    title.length <= MAX_TITLE &&
    requirement.length <= MAX_REQUIREMENT &&
    content.slice(matched.length) === TAIL
  );
}
