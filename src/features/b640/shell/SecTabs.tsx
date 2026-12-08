import { useEffect, useRef } from 'react';
import { Link } from './Link';

export interface SecTab {
  readonly label: string;
  readonly path: string;
  readonly current: boolean;
  /** Число у названия вкладки (макет v2, 1440); ноль и непрочитанное не показываются. */
  readonly count?: number;
}

export interface SecTabsProps {
  /** Подпись навигации для чтения с экрана: «Разделы профиля». */
  readonly label: string;
  readonly tabs: readonly SecTab[];
  readonly className?: string;
}

/** Место под затухание у края строки: текущая вкладка под него не уходит. */
const FADE_ROOM = 40;

/**
 * Вкладки раздела над страницей. На 390 строка прокручивается: текущая вкладка
 * видна целиком, у края, за которым есть ещё вкладки, — затухание.
 */
export function SecTabs({ label, tabs, className }: SecTabsProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const currentPath = tabs.find((tab) => tab.current)?.path;

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const current = row.querySelector<HTMLElement>('[aria-current="page"]');
    // По видимым краям: у строки есть рамка и поля. Повтор следующим кадром — после стилей раздела.
    const reveal = () => {
      if (!current) return;
      row.scrollLeft = 0;
      const past = current.getBoundingClientRect().right - row.getBoundingClientRect().right;
      if (past > -FADE_ROOM) row.scrollLeft = past + FADE_ROOM;
    };
    reveal();
    const frame = requestAnimationFrame(reveal);
    // Стили раздела и шрифт приходят позже: ширина вкладок меняется после первого кадра.
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal);
    sized?.observe(row);
    if (current) sized?.observe(current);
    const mark = () => {
      const max = row.scrollWidth - row.clientWidth;
      row.classList.toggle('r6-fade-l', max > 1 && row.scrollLeft > 1);
      row.classList.toggle('r6-fade-r', max > 1 && row.scrollLeft < max - 1);
    };
    mark();
    row.addEventListener('scroll', mark, { passive: true });
    window.addEventListener('resize', mark);
    return () => {
      cancelAnimationFrame(frame);
      sized?.disconnect();
      row.removeEventListener('scroll', mark);
      window.removeEventListener('resize', mark);
    };
  }, [currentPath]);

  return (
    <nav className={className ? `${className} sec-tabs` : 'sec-tabs'} aria-label={label}>
      <div className="sec-tabs-in" ref={rowRef}>
        {tabs.map((tab) => (
          <Link key={tab.path} to={tab.path} aria-current={tab.current ? 'page' : undefined}>
            {tab.label}
            {tab.count ? <span className="n only-desk">{tab.count}</span> : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}
