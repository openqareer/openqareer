import { startHhChatPoller } from './hhChatPoller';
import { startHhRaisePoller } from './hhRaisePoller';

/**
 * Фоновые дела настольного приложения на hh.ru; в браузере не запускаются.
 * B699 — автоподнятие резюме; B795 — ответы и «Открыть сообщение», нажатые с любого устройства.
 */
export function startHhPollers(): () => void {
  const stops = [startHhRaisePoller(), startHhChatPoller()];
  return () => stops.forEach((stop) => stop());
}
