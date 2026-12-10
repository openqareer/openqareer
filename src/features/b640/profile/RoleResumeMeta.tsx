import { useEffect, useState } from 'react';
import { pluralRu } from '../../../../shared/pluralRu';
import { getResumeStudio } from '../../resume/resumeApi';
import { roleResumeFromProfile } from './roleResume';
import { roleResumePages } from './roleResumeApi';

const PAGES: [string, string, string] = ['страница', 'страницы', 'страниц'];

/** Число страниц PDF под роль: приходит после показа экрана, при сбое строки о страницах нет. */
export function useRoleResumePages(title: string): number | null {
  const [pages, setPages] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setPages(null);
    getResumeStudio()
      .then((studio) => {
        const resume = roleResumeFromProfile(studio, title);
        return resume ? roleResumePages(resume) : null;
      })
      .then((count) => {
        if (alive) setPages(count);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [title]);
  return pages;
}

/** Строка под названием резюме: «Русский и английский · 2 страницы»; что неизвестно, не пишем. */
export function resumeMetaLine(languages: string | null, pages: number | null): string | null {
  const parts = [languages, pages === null ? null : pluralRu(pages, PAGES)].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

interface ResumeMetaProps {
  readonly title: string;
  readonly languages: string | null;
  readonly as: 'p' | 'small';
  readonly className?: string;
}

export function ResumeMeta({ title, languages, as: Tag, className }: ResumeMetaProps) {
  const line = resumeMetaLine(languages, useRoleResumePages(title));
  return line ? <Tag className={className}>{line}</Tag> : null;
}
