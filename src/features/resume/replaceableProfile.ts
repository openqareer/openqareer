import { getResumeStudio } from './resumeApi';
import { forgetSharedRead } from './sharedRead';

/**
 * Есть ли что заменять новым резюме: число мест работы заполненного профиля, `null` — терять
 * нечего. Сбой чтения — считаем, что есть что.
 */
export async function replaceableProfile(): Promise<number | null> {
  try {
    forgetSharedRead('resume');
    const { draft } = await getResumeStudio();
    if (!draft) return null;
    const { experience, skills, education } = draft;
    const filled = [experience, skills, education].some((list) => (list?.length ?? 0) > 0);
    return filled ? (experience?.length ?? 0) : null;
  } catch {
    return 0;
  }
}
