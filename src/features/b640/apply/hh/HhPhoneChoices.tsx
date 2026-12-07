/** Выбор резюме hh.ru на 390 (g06z): строка с итогом сверки и «Выбрать»; подтверждает подвал листа. */
import { Button } from '../../kit';
import { resumeFitLine } from '../model/phoneTexts';
import type { ResumeChoicesProps } from './HhResumeSheet';

export function PhoneChoices(props: ResumeChoicesProps) {
  const { resumes, review, selectedId, onSelect, optimize, onOptimize } = props;
  return (
    <ul className="ap-picks" aria-label="Резюме на hh.ru">
      {resumes.map((resume) => {
        const fit = review?.resumes.find((item) => item.resumeId === resume.id);
        const line = resumeFitLine(fit);
        const chosen = selectedId === resume.id;
        return (
          <li key={resume.id}>
            <div className="ap-pick-t">
              <b>{resume.title}</b>
              <span>{line ?? resume.updatedLabel}</span>
            </div>
            {review?.recommendedId === resume.id ? <span className="tag ok">Рекомендуем</span> : null}
            {chosen ? (
              <span className="ap-picked" role="status">
                Выбрано
              </span>
            ) : (
              <Button variant="quiet" onClick={() => onSelect(resume.id)}>
                Выбрать
              </Button>
            )}
            {chosen && (fit?.editCount ?? 0) > 0 ? (
              <label className="hh2-opt">
                <input
                  type="checkbox"
                  checked={optimize}
                  onChange={(event) => onOptimize(event.target.checked)}
                />
                Оптимизировать
              </label>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
