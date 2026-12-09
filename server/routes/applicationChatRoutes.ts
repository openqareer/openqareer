import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CHAT_ID_MAX_LENGTH,
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_MESSAGES_MAX,
  type ApplicationChatSync,
  type ApplicationChatView,
} from '../../shared/applicationChat';
import { hhVacancyIdFromUrl } from '../../shared/hhCandidateSession';
import { SqliteApplicationChatRepository } from '../candidate/sqliteApplicationChatRepository';
import { SqliteChatRequestRepository } from '../candidate/sqliteChatRequestRepository';
import { SqliteHhSessionRepository } from '../candidate/sqliteHhSessionRepository';
import { ApplicationNotFoundError } from '../data/store/errors';
import type { RouteDeps } from './deps';
import { authenticateCandidate, csrfError, hasSafeMutationOrigin, sendError } from './helpers';
import { registerChatRequestRoutes } from './chatRequestRoutes';
import { isoDateField } from './isoDateField';

/**
 * B795: переписка по отклику. Присылает её приложение, прочитав чат в сессии кандидата;
 * читает карточка отклика с любого устройства.
 */
export const params = z.object({ id: z.string().min(1).max(200) });
const message = z
  .object({
    from: z.enum(['employer', 'candidate']),
    text: z.string().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
    sentAt: isoDateField,
  })
  .strict();
const syncSchema = z
  .object({
    chatId: z.string().regex(/^\d+$/u).max(CHAT_ID_MAX_LENGTH),
    listCount: z.number().int().min(0).max(100_000),
    listArchived: z.boolean(),
    unread: z.boolean(),
    unreadAt: isoDateField.nullable(),
    history: z
      .object({ closed: z.boolean(), messages: z.array(message).max(CHAT_MESSAGES_MAX) })
      .strict()
      .nullable(),
  })
  .strict();

export interface ChatDeps extends RouteDeps {
  readonly chats: SqliteApplicationChatRepository;
  readonly requests: SqliteChatRequestRepository;
  readonly hh: SqliteHhSessionRepository;
}

export interface Signed {
  readonly candidateId: string;
  readonly applicationId: string;
  readonly onHh: boolean;
}

export function signed(
  deps: ChatDeps,
  request: FastifyRequest,
  reply: FastifyReply,
): Signed | null {
  const { candidateStore, authService, config } = deps;
  const candidate = authenticateCandidate(request, reply, candidateStore, authService, config);
  if (!candidate) return null;
  const { id } = params.parse(request.params);
  const application = candidateStore.getApplication(candidate.id, id);
  if (!application) throw new ApplicationNotFoundError(id);
  return {
    candidateId: candidate.id,
    applicationId: id,
    onHh: Boolean(hhVacancyIdFromUrl(application.vacancy?.url)),
  };
}

export const ok = (request: FastifyRequest, data: unknown) => ({
  data,
  meta: { requestId: request.id },
});

export function chatView(deps: ChatDeps, who: Signed): ApplicationChatView {
  const chat = deps.chats.get(who.candidateId, who.applicationId);
  const asked = deps.requests.forApplication(who.candidateId, who.applicationId, new Date());
  const reply = asked.find((request) => request.kind === 'reply');
  return {
    connected: Boolean(chat) || deps.hh.getSnapshot(who.candidateId) !== null,
    chat,
    reply: reply ? { text: reply.text, state: reply.state } : null,
    opening: asked.find((request) => request.kind === 'open')?.state ?? null,
  };
}

/** Прочитанное в чате снимает и то, что по нему ждало. */
function store(deps: ChatDeps, who: Signed, sync: ApplicationChatSync): void {
  const before = deps.chats.chatId(who.candidateId, who.applicationId);
  deps.chats.save(who.candidateId, who.applicationId, sync, new Date());
  if (before && before !== sync.chatId) {
    deps.requests.discard(who.candidateId, who.applicationId);
  } else if (sync.history) {
    deps.requests.settleDelivered(who.candidateId, who.applicationId, sync.history.messages);
  }
}

function register(app: FastifyInstance, deps: ChatDeps): void {
  const base = '/api/v1/candidate/applications/:id/chat';
  const write = { config: { rateLimit: { max: 600, timeWindow: '1 hour' } } };
  app.get('/api/v1/candidate/application-chats', async (request, reply) => {
    const { candidateStore, authService, config } = deps;
    const candidate = authenticateCandidate(request, reply, candidateStore, authService, config);
    return candidate ? ok(request, deps.chats.marks(candidate.id)) : reply;
  });
  app.get(base, async (request, reply) => {
    const who = signed(deps, request, reply);
    return who ? ok(request, chatView(deps, who)) : reply;
  });
  // Сто реплик кириллицей не помещаются в общий предел тела запроса.
  app.put(base, { ...write, bodyLimit: 2 * 1024 * 1024 }, async (request, reply) => {
    if (!hasSafeMutationOrigin(request, deps.config)) return csrfError(request, reply);
    const who = signed(deps, request, reply);
    if (!who) return reply;
    const parsed = syncSchema.safeParse(request.body ?? {});
    if (!parsed.success || !who.onHh) {
      return sendError(reply, request, 400, 'invalid_chat', 'Переписка не прочиталась.', false);
    }
    store(deps, who, parsed.data);
    return ok(request, chatView(deps, who));
  });
  app.post(`${base}/seen`, write, async (request, reply) => {
    if (!hasSafeMutationOrigin(request, deps.config)) return csrfError(request, reply);
    const who = signed(deps, request, reply);
    if (!who) return reply;
    deps.chats.markSeen(who.candidateId, who.applicationId);
    return ok(request, chatView(deps, who));
  });
}

export function registerApplicationChatRoutes(app: FastifyInstance, deps: RouteDeps): void {
  const options = {
    databasePath: deps.config.databasePath,
    encryptionKey: deps.config.dataEncryptionKey,
  };
  const chats = new SqliteApplicationChatRepository(options);
  const hh = new SqliteHhSessionRepository(options);
  const requests = new SqliteChatRequestRepository(options);
  app.addHook('onClose', async () => {
    chats.close();
    requests.close();
    hh.close();
  });
  const bound: ChatDeps = { ...deps, chats, requests, hh };
  register(app, bound);
  registerChatRequestRoutes(app, bound);
}
