/** Слова, которыми площадки и коннекторы подменяют неназванного работодателя. */
const PLACEHOLDERS: ReadonlySet<string> = new Set([
  'компания не указана',
  'компания скрыта',
  'не указано',
  'tech company',
  'it company',
  'unknown',
]);

/** Имя работодателя или `null`, если вместо него пусто или замена. */
export function namedEmployer(value: string | null | undefined): string | null {
  const name = value?.trim();
  return name && !PLACEHOLDERS.has(name.toLowerCase()) ? name : null;
}
