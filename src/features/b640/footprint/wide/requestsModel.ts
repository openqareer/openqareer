import { pluralRu } from '../../../../../shared/pluralRu';
import type { PlanItem } from '../footprintModel';

const KIND_WORDS: Partial<Record<PlanItem['kind'], string>> = {
  name: 'имени',
  username: 'нику',
  email: 'почте',
};

/** «По имени, почте и 2 ссылкам» — по чему шла последняя проверка; нечего назвать — `null`. */
export function searchedBy(
  plan: readonly PlanItem[],
  selectedQueryIds: readonly string[],
): string | null {
  const selected = new Set(selectedQueryIds);
  const used = plan.filter((item) => selected.has(item.id));
  const words = [...new Set(used.flatMap((item) => KIND_WORDS[item.kind] ?? []))];
  const links = new Set(used.filter((item) => item.kind === 'profile_url').map((i) => i.preview));
  const all =
    links.size > 0 ? [...words, pluralRu(links.size, ['ссылке', 'ссылкам', 'ссылкам'])] : words;
  if (all.length === 0) return null;
  const head = all.slice(0, -1).join(', ');
  return `По ${head ? `${head} и ` : ''}${all.at(-1)}`;
}
