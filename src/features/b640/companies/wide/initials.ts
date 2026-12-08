/** «Гранд Ритейл» → «ГР», «Норникель» → «Н»: первые буквы двух первых слов. */
export function initials(name: string): string {
  const letters = name
    .split(/\s+/u)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, '').charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join('');
  return letters ? letters.toLocaleUpperCase('ru-RU') : '·';
}
