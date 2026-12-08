import { COMPARE_ROWS } from '../../site/tariffsPageContent';

/** Строки таблицы на 390: короткая подпись и строка сетки лендинга, из которой берутся значения. */
const PHONE_ROWS: readonly (readonly [label: string, source: string])[] = [
  ['Роли', 'Оценка соответствия вакансии'],
  ['Отклики', 'Сопроводительное письмо и резюме под вакансию'],
  ['Автоотклики', 'Автоотклики'],
  ['Консультант, диалоги', 'ИИ карьерный консультант'],
  ['Пробные интервью', 'Тренировки собеседований'],
  ['Ведение LinkedIn', 'Ведение аккаунта LinkedIn'],
];

export interface CompareColumnRow {
  readonly label: string;
  /** По тарифам в порядке Free, Standard, Pro, Max. */
  readonly values: readonly string[];
}

function sourceCells(label: string): readonly string[] {
  for (const row of COMPARE_ROWS) {
    if ('cells' in row && row.label === label) return row.cells;
  }
  throw new Error(`в сетке тарифов нет строки «${label}»`);
}

/** Значение ячейки лендинга в узкой колонке: без «в месяц», «роли» и «диалогов». */
function short(cell: string): string {
  if (cell === 'y') return 'есть';
  if (cell === 'n') return 'нет';
  if (cell === 'без ограничений') return 'без лимита';
  return cell.replace(/ (в месяц|роль|роли|диалога|диалогов)/gu, '');
}

export function compareColumns(): readonly CompareColumnRow[] {
  return PHONE_ROWS.map(([label, source]) => ({ label, values: sourceCells(source).map(short) }));
}

export function includedEverywhere(): readonly string[] {
  return COMPARE_ROWS.flatMap((row) =>
    'cells' in row && row.cells.every((cell) => cell === 'y') ? [row.label] : [],
  );
}
