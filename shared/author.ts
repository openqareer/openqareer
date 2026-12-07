/**
 * Автор материалов: карточка в статьях /blog и /guides и `author` в разметке
 * Article. С 07.12 есть страница автора (`AUTHOR_PAGE_PATH`) и страница
 * «О проекте» (`ABOUT_PATH`) с одним и тем же био.
 *
 * ФОТО В СТАТЬЯХ — ОДИН ИСТОЧНИК: `AUTHOR_PHOTO_PATH` отдаёт сервер из
 * текущего фото профиля аккаунта `AUTHOR_ACCOUNT`. Карточка на /about и
 * странице автора использует файл `AUTHOR_CARD_PHOTO_PATH` из `public/`:
 * это ВРЕМЕННЫЙ снимок 100x100, его заменяют квадратом от 800 px под тем же
 * именем; вёрстка карточки это выдерживает.
 */
import { SITE_ORIGIN } from './siteOrigin';

export const AUTHOR_PHOTO_PATH = '/authors/alexey-denisov/photo';
/** Страница автора: карточка и список всех материалов. */
export const AUTHOR_PAGE_PATH = '/authors/alexey-denisov';
export const ABOUT_PATH = '/about';
/** Временный снимок карточки автора (100x100) в `public/`. */
export const AUTHOR_CARD_PHOTO_PATH = '/authors/alexey-denisov.jpg';
/** Логин владельца; фото читается из профиля этого аккаунта. */
export const AUTHOR_ACCOUNT = 'adenisov.test';

export const AUTHOR = {
  name: 'Алексей Денисов',
  jobTitle: 'CEO openqareer',
  note: 'Отвечает за то, что openqareer пишет кандидатам.',
  linkedin: 'https://www.linkedin.com/in/alexeydenisov/',
} as const;

/** Роль на страницах «О проекте» и автора. */
export const AUTHOR_ROLE = 'основатель';
export const AUTHOR_BIO =
  'Пятнадцать лет отвечал за технологии и ИТ-операции в крупных компаниях: энергетика, облачные сервисы, корпоративное образование. Работал с компаниями Россети Цифра, VK Tech и Корпоративным университетом Сбербанка, а также в Kaspersky. Сооснователь Fishance Berhad (Малайзия). Привык к сложным сервисам, командам и поддержке клиентов, поэтому делает openqareer так, чтобы выбор роли опирался на данные, а не на догадки.';

export const AUTHOR_PHOTO_URL = `${SITE_ORIGIN}${AUTHOR_PHOTO_PATH}`;

/** Person для `author` / `creator`: имя, должность, фото, LinkedIn, сайт. */
export function authorReference(): Record<string, unknown> {
  return {
    '@type': 'Person',
    name: AUTHOR.name,
    jobTitle: AUTHOR.jobTitle,
    image: AUTHOR_PHOTO_URL,
    sameAs: [AUTHOR.linkedin],
    url: `${SITE_ORIGIN}/`,
  };
}
