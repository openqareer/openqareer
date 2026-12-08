import { apiFetch, readData } from '../../coach/apiClient';

/** B843: «Импортировать данные из резюме / профиля» подключённой площадки. */
export async function setConnectionImportProfile(
  platform: 'linkedin' | 'hh',
  enabled: boolean,
): Promise<void> {
  const response = await apiFetch(`/api/v1/candidate/connections/${platform}/import-profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
  await readData<{ importProfile: boolean }>(response);
}
