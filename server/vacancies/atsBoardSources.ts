import { atsBoardContract, atsBoardSourceId, MOKAHR_ROBOTS_DISALLOWED_BOARDS, type AtsProvider } from './atsBoardAdapters';
import { mokahrBoardParts } from './atsBoardExternalProviders';
import { MEASURED_ATS_BOARDS } from './atsBoardMeasurements';
import type { RegisteredVacancySource, VacancySourceMeasurement } from './defaultVacancySources';

/**
 * B202 — доска работодателя, найденная живой пробой, становится источником.
 *
 * Запись здесь появляется только после того, как адрес ответил вакансиями с
 * маршрута продукта: реестр из догадок — ровно то, что наполнило продукт
 * площадками, которые не могли вернуть ничего (B161, B199).
 */
export interface MeasuredAtsBoard {
  readonly company: string;
  readonly provider: AtsProvider;
  /** Слаг доски у провайдера — то, что подставляется в адрес. */
  readonly board: string;
  /** Human-facing careers page; the polling endpoint remains a separate contract field. */
  readonly publicUrl?: string;
  /** Сколько вакансий отдал замер. Ноль сюда не попадает. */
  readonly jobs: number;
  readonly observedAt: string;
  /** Из какого списка владельца пришла компания (провенанс B199/B201). */
  readonly lists: readonly string[];
}

/**
 * Доски работодателей меняются медленнее агрегаторов: вакансия висит неделями,
 * а лента отдаёт весь список целиком. Публичный JSON-API сервиса держит
 * десятки запросов: раз в три часа (B628) — при 720 минутах 720 досок давали
 * не больше 60 опросов в час.
 */
export const ATS_REFRESH_INTERVAL_MINUTES = 180;

export function atsBoardSource(measured: MeasuredAtsBoard): RegisteredVacancySource {
  const contract = atsBoardContract(measured.provider);
  const endpointUrl = contract.endpoint(measured.board);
  const boardUrl = contract.boardUrl(measured.board);
  const explicitPublicUrl = measured.publicUrl?.trim() ?? '';
  const explicitIsApiOnly = explicitPublicUrl === endpointUrl && boardUrl !== endpointUrl;
  const parsed = explicitPublicUrl ? URL.parse(explicitPublicUrl) : null;
  const explicitValid =
    parsed !== null &&
    parsed.protocol === 'https:' &&
    Boolean(parsed.hostname) &&
    !parsed.username &&
    !parsed.password &&
    !parsed.port;
  const publicUrl = explicitValid && !explicitIsApiOnly ? explicitPublicUrl : boardUrl;
  const mokahrParts = measured.provider === 'mokahr' ? mokahrBoardParts(measured.board) : null;
  const mokahrForbidden =
    mokahrParts !== null && MOKAHR_ROBOTS_DISALLOWED_BOARDS.has(mokahrParts.join('/').toLowerCase());
  const boardBlockReason = contract.blockedBoards?.[measured.board.toLowerCase()];
  const forbidden = contract.crawlPermission === 'robots_forbidden' || mokahrForbidden;
  const permissionUnknown = contract.crawlPermission === 'unknown';
  const readinessPending = contract.adapterReadiness === 'pending' || !publicUrl;
  const isOriginalOverride =
    measured.board === 'BoschGroup' || measured.board === 'visa';
  const smartRecruitersOverride =
    measured.provider === 'smartrecruiters'
      ? {
          grantedBy: 'owner' as const,
          grantedOn: isOriginalOverride ? '2026-09-19' : '2026-11-06',
          basis:
            'Владелец разрешил читать публичный SmartRecruiters Job Postings API для вакансий работодателей и показывать для SEO; API возвращает только публичный каталог и сохраняет ссылку на источник.',
        }
      : undefined;
  const freehireProviderOverride =
    measured.provider === 'ukg' || measured.provider === 'ukgready'
      ? {
          grantedBy: 'owner' as const,
          grantedOn: '2026-12-05',
          basis:
            'Владелец OpenQareer подтвердил использование адаптеров FreeHire для сбора вакансий; этот source-specific коннектор переносит соответствующий публичный ATS reader.',
        }
      : undefined;
  const robotsOverride = smartRecruitersOverride ?? freehireProviderOverride;
  const disabledReason = boardBlockReason
    ? `${contract.name}: ${boardBlockReason}`
    : mokahrForbidden
      ? `robots.txt запрещает доску ${measured.board} для MokaHR; API-адаптер подготовлен, источник ждёт разрешения.`
      : forbidden
        ? `${contract.name} запретил обход словами: ${contract.robotsNote}. Адаптер написан и ждёт права, а не догадки.`
        : permissionUnknown
          ? `${contract.name}: правила robots.txt конкретного работодателя не подтверждены.`
          : !publicUrl
            ? `${contract.name}: публичная страница работодателя не подтверждена, источник ждёт точную ссылку.`
            : readinessPending
              ? `${contract.name}: источник ждёт локальной проверки точного endpoint перед включением.`
              : undefined;
  return {
    id: atsBoardSourceId(measured.provider, measured.board),
    name: measured.company,
    type: 'json_api',
    accessClass: 'api',
    market: `Своя доска работодателя (${contract.name})`,
    ...(publicUrl ? { publicUrl } : {}),
    addressStatus:
      forbidden ? 'robots_forbidden' : boardBlockReason || readinessPending || permissionUnknown ? 'route_limited' : 'live',
    enabled: !forbidden && !boardBlockReason && !permissionUnknown && !readinessPending,
    ...(disabledReason ? { disabledReason } : {}),
    targetUrl: contract.endpoint(measured.board),
    refreshIntervalMinutes: contract.refreshIntervalMinutes ?? ATS_REFRESH_INTERVAL_MINUTES,
    itemsFoundTotal: 0,
    itemsActiveTotal: 0,
    ...(robotsOverride ? { robotsOverride } : {}),
  };
}

export const ATS_BOARD_SOURCES: readonly RegisteredVacancySource[] =
  MEASURED_ATS_BOARDS.map(atsBoardSource);

/**
 * Замер доски в той же форме, в какой его читает реестр: включённый источник
 * без наблюдения с маршрута продукта запрещён (B199).
 */
export const ATS_BOARD_MEASUREMENTS: Readonly<Record<string, readonly VacancySourceMeasurement[]>> =
  Object.fromEntries(
    MEASURED_ATS_BOARDS.map((measured) => [
      atsBoardSourceId(measured.provider, measured.board),
      [
        {
          items: measured.jobs,
          observedAt: measured.observedAt,
          route: 'eu-prod' as const,
          note: `доска ${measured.board} у ${atsBoardContract(measured.provider).name}`,
        },
      ],
    ]),
  );
