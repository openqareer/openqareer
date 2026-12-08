const TITLE_MAX = 80;

export interface PostText {
  readonly title: string;
  /** null — всё уже в заголовке. */
  readonly body: string | null;
}

/** У поста ленты есть только отрывок: первое предложение идёт в заголовок, остальное — под ним. */
export function splitExcerpt(excerpt: string): PostText {
  const text = excerpt.trim();
  if (!text) return { title: 'Пост из ленты', body: null };
  const [, first, rest] = /^([\s\S]+?[.!?…])\s+([\s\S]+)$/.exec(text) ?? [];
  if (first && rest && first.length <= TITLE_MAX)
    return { title: first.replace(/(?<!\.)\.$/, ''), body: rest };
  if (text.length <= TITLE_MAX) return { title: text, body: null };
  return { title: `${text.slice(0, TITLE_MAX)}…`, body: text };
}
