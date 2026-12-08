import type { FastifyReply, FastifyRequest } from 'fastify';
import { deviceLabelOf } from '../auth/deviceLabel';
import type { RouteDeps } from './deps';
import { extractSessionToken, setSessionCookie } from './helpers';

/** B754: название устройства сессии из user agent; пишется один раз, первым — при входе. */
export function labelDevice(
  deps: RouteDeps,
  request: FastifyRequest,
  sessionToken: string = extractSessionToken(request, deps.config),
): void {
  const label = deviceLabelOf(request.headers['user-agent'], request.headers.origin);
  if (label) deps.authService.labelSession?.(sessionToken, label);
}

/** B843: `request.ip` верит X-Forwarded-For только от локального прокси. */
export function recordDeviceIp(
  deps: RouteDeps,
  request: FastifyRequest,
  sessionToken: string,
): void {
  try {
    deps.authService.recordSessionIp?.(sessionToken, request.ip);
  } catch (error) {
    // Сессия уже создана: занятая база не должна превращать вход в ошибку. Адрес не логируется.
    request.log.warn(
      { reason: error instanceof Error ? error.name : 'unknown' },
      'session-ip-skipped',
    );
  }
}

/** Новая сессия: cookie, название устройства и адрес из запроса, которым она открыта. */
export function startSession(
  deps: RouteDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  sessionToken: string,
): void {
  setSessionCookie(reply, sessionToken, deps.config.secureCookies);
  labelDevice(deps, request, sessionToken);
  recordDeviceIp(deps, request, sessionToken);
}
