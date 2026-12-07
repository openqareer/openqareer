import { useState } from 'react';
import { getResumeStudio } from '../../resume/resumeApi';
import { forgetSharedRead } from '../../resume/sharedRead';
import { Icon, useToast, type IconName } from '../kit';
import { roleResumeFromProfile } from './roleResume';
import { ROLE_RESUME_FAILED, roleResumePdf } from './roleResumeApi';

type Action = 'open' | 'download';

/** Свежий профиль → PDF: «Открыть» и «Скачать» дают тот же файл, что увидит работодатель. */
async function buildPdf(title: string): Promise<{ readonly blob: Blob; readonly name: string }> {
  forgetSharedRead('resume');
  const resume = roleResumeFromProfile(await getResumeStudio(), title);
  if (!resume) throw new Error(ROLE_RESUME_FAILED);
  const name = [resume.fullName, title].filter(Boolean).join(' — ') || 'Резюме';
  return { blob: await roleResumePdf(resume), name: `${name}.pdf` };
}

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

interface ActionButtonProps {
  readonly action: Action;
  readonly icon: IconName;
  readonly text: string | null;
  readonly label: string;
  readonly busy: Action | null;
  readonly onRun: (action: Action) => void;
}

function ActionButton({ action, icon, text, label, busy, onRun }: ActionButtonProps) {
  return (
    <button
      className={text ? 'btn is-quiet' : 'icon-btn'}
      type="button"
      aria-label={label}
      aria-busy={busy === action}
      disabled={busy !== null}
      onClick={() => onRun(action)}
    >
      <Icon name={icon} />
      {text}
    </button>
  );
}

/**
 * s01 по макету: стрелка открывает PDF резюме под роль в новой вкладке (там же печать),
 * загрузка скачивает его. Вкладка открывается сразу по нажатию: после ожидания браузер
 * её бы не открыл. Не открылась — файл скачивается.
 */
export function RoleResumeActions({
  title,
  openIcon = 'arrow',
  labeled = false,
}: {
  readonly title: string;
  /** На 390 в макете G8 «открыть» — глаз. */
  readonly openIcon?: IconName;
  /** На 1440 в макете g08 это кнопки с подписями «Открыть» и «PDF». */
  readonly labeled?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<Action | null>(null);

  async function run(action: Action) {
    const tab = action === 'open' ? window.open('', '_blank') : null;
    setBusy(action);
    try {
      const { blob, name } = await buildPdf(title);
      if (tab) tab.location.href = URL.createObjectURL(blob);
      else saveFile(blob, name);
    } catch (reason) {
      tab?.close();
      toast.show({ text: reason instanceof Error ? reason.message : ROLE_RESUME_FAILED });
    } finally {
      setBusy(null);
    }
  }

  const shared = { busy, onRun: (action: Action) => void run(action) };

  return (
    <>
      <ActionButton
        {...shared}
        action="open"
        icon={labeled ? 'eye' : openIcon}
        text={labeled ? 'Открыть' : null}
        label={`Открыть резюме «${title}»`}
      />
      <ActionButton
        {...shared}
        action="download"
        icon="download"
        text={labeled ? 'PDF' : null}
        label={`Скачать резюме «${title}»`}
      />
    </>
  );
}
