// Сверка «Интервью» с макетом interview.html: шаги, до которых нужен путь по экранам или отдельный мок.
// Данные те же, что у e2e интервью (Арка Холдинг); тексты отличаются от макета, сверяется геометрия.
import type { Page } from '@playwright/test';
import { mockInterview } from '../mockInterviewFixture';
import { mockPrep, PREP_NOW } from '../interviewFixture';
import { mockPractice } from '../practiceFixture';

export interface InterviewParityState {
  readonly id: string;
  readonly root: string;
  readonly open: (page: Page) => Promise<void>;
}

const SETTLE_MS = 1000;
const BASE = '/app/responses/r-arka';

async function settle(page: Page, node: string): Promise<void> {
  await page
    .locator(`[data-b640-node="${node}"]`)
    .first()
    .waitFor({ state: 'visible', timeout: 20_000 });
  await page.waitForTimeout(SETTLE_MS);
}

/** Окно приложения: мост .app отвечает на права записи, запросы к API идёт обычным fetch (как в consultant-field). */
async function asDesktopApp(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem('openqareer_session_token', 'desktop-e2e-session');
    const bridge = {
      invoke: async (command: string, args: Record<string, unknown>) => {
        if (command === 'recording_permissions') {
          return { supported: true, microphone: 'granted', screen: 'granted' };
        }
        if (command !== 'desktop_native_fetch') return {};
        const request = args.request as {
          url: string;
          method: string;
          headers?: Record<string, string>;
          body?: string;
        };
        const response = await fetch(request.url, {
          method: request.method,
          headers: request.headers,
          ...(request.body ? { body: request.body } : {}),
        });
        return {
          status: response.status,
          ok: response.ok,
          headers: Object.fromEntries(response.headers.entries()),
          body: await response.text(),
        };
      },
    };
    Object.assign(window, { isTauri: true, __TAURI_INTERNALS__: bridge });
  });
}

/** Распознавание речи заглушено: в безоконном Chromium настоящая диктовка подвешивает страницу. */
async function speechStub(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class FakeSpeechRecognition {
      static available = async () => 'available';
      processLocally = false;
      lang = '';
      continuous = false;
      interimResults = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onstart?.();
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }
    Object.assign(window, { SpeechRecognition: FakeSpeechRecognition });
  });
}

const LINES = [
  {
    speaker: null,
    startMs: 0,
    endMs: 4_000,
    text: 'Расскажите, как вы снижали затраты на инфраструктуру.',
  },
  {
    speaker: null,
    startMs: 9_000,
    endMs: 30_000,
    text: 'Мы перенесли кластеры и сократили счёт на тридцать процентов.',
  },
];

const FINDINGS = {
  questions: [
    {
      atMs: 0,
      question: 'Как снижали затраты на инфраструктуру',
      summary: 'Рассказали про перенос кластеров',
      prepared: true,
      quote: 'сократили счёт на тридцать процентов',
      fix: null,
    },
  ],
  agreements: [{ atMs: 9_000, text: 'Ответ до пятницы', quote: 'перенесли кластеры' }],
  nextPrep: ['Цифры по команде'],
};

const VOICES_NONE = { status: 'none', candidate: null, items: [] };

function debriefView(ready: boolean) {
  return {
    interviewId: 'iv-1',
    scheduledAt: '2026-11-09T12:00:00.000Z',
    format: 'Видео',
    interviewerName: 'Ирина Петрова',
    recording: {
      id: 'rec-1',
      status: 'ready',
      source: 'upload',
      startedAt: '2026-11-09T12:00:00.000Z',
      gaps: 0,
    },
    transcript: LINES,
    metrics: {
      durationMs: 30_000,
      candidateShare: null,
      interviewerShare: null,
      wordsPerMinute: 120,
      longPauses: 1,
    },
    analysis: ready
      ? { status: 'ready', findings: FINDINGS, answeredBy: 'openrouter z-ai/glm' }
      : { status: 'none' },
    notes: null,
    voices: VOICES_NONE,
  };
}

/** Разбор после интервью: Max, запись разговоров включена, разбор готов. */
async function openDebrief(
  page: Page,
  path: string,
  node: string,
  desktop: boolean,
): Promise<void> {
  await page.clock.setFixedTime(new Date(PREP_NOW));
  if (desktop) await asDesktopApp(page);
  await mockPrep(page, { interviewRecording: true, plan: 'max', mockup: 'ladoga' });
  await page.route('**/api/v1/candidate/applications/r-arka/debrief**', (route) =>
    route.fulfill({ json: { data: debriefView(node === 'i04') } }),
  );
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  await settle(page, node);
}

export const INTERVIEW_PARITY_STATES: readonly InterviewParityState[] = [
  {
    id: 'interview#otvet',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockPrep(p, { mockup: 'north' });
      await p.goto('/app/responses/next/interview', { waitUntil: 'domcontentloaded' });
      await settle(p, 'i01');
      await p.getByRole('button', { name: 'Подготовить ответ' }).click();
      await p.waitForTimeout(SETTLE_MS);
    },
  },
  {
    id: 'interview#probnoe',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockInterview(p, {});
      await p.goto(`${BASE}/interview/mock`, { waitUntil: 'domcontentloaded' });
      await settle(p, 'i02');
    },
  },
  {
    id: 'interview#trenirovka',
    root: 'main',
    open: async (p) => {
      await speechStub(p);
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockPractice(p, {});
      await p.goto(`${BASE}/interview/practice`, { waitUntil: 'domcontentloaded' });
      await settle(p, 'i03');
    },
  },
  {
    id: 'interview#kogda',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockPrep(p, { noInterview: true });
      await p.goto(`${BASE}/interview`, { waitUntil: 'domcontentloaded' });
      await settle(p, 'i01d');
    },
  },
  {
    id: 'interview#net',
    root: 'main',
    open: async (p) => {
      await p.clock.setFixedTime(new Date(PREP_NOW));
      await mockPrep(p, { noResponses: true });
      await p.goto('/app/responses/next/interview', { waitUntil: 'domcontentloaded' });
      await settle(p, 'i01');
    },
  },
  {
    id: 'interview#razbor',
    root: 'main',
    open: (p) => openDebrief(p, `${BASE}/debrief`, 'i04', false),
  },
  {
    id: 'interview#razbor-app',
    root: 'main',
    open: (p) => openDebrief(p, `${BASE}/debrief`, 'i04', true),
  },
  {
    id: 'interview#zapis',
    root: 'main',
    open: (p) => openDebrief(p, `${BASE}/debrief/record`, 'i04b', true),
  },
  {
    id: 'interview#zagruzka',
    root: 'main',
    open: (p) => openDebrief(p, `${BASE}/debrief/upload`, 'i04c', false),
  },
];
