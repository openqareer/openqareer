import type { ResumeDraft } from '../../resume/resumeTypes';
import { Button, Link } from '../kit';
import { buildNodePath } from '../routes';
import { StudyPeriod, useEducationEditor } from './EducationEditScreen';
import { TextField } from './ExperienceFields';
import { SaveFailed } from './SaveFailed';
import './my-experience-sheets.css';

const FAILED = 'Образование не сохранилось.';

/** g09z «Правка образования»: форма на месте записи. */
export function EducationInline({ entry }: { readonly entry: ResumeDraft['education'][number] }) {
  const { form, errors, change, submit, busy, error } = useEducationEditor(entry, FAILED);
  return (
    <form
      className="pf-form mx-place mx-edit is-edu"
      aria-label="Правка образования"
      noValidate
      onSubmit={submit}
    >
      <TextField
        id="edu"
        label="Учебное заведение"
        value={form.institution}
        error={errors.institution}
        onChange={(institution) => change({ institution })}
      />
      <TextField
        id="edq"
        label="Направление"
        value={form.qualification}
        error={undefined}
        onChange={(qualification) => change({ qualification })}
      />
      <StudyPeriod form={form} error={errors.period} onChange={change} calendar />
      {error ? <SaveFailed text={error} /> : null}
      <div className="mx-place-acts">
        <Button type="submit" busy={busy}>
          Сохранить образование
        </Button>
        <Link className="btn is-quiet" to={buildNodePath('s01')}>
          Отменить
        </Link>
      </div>
    </form>
  );
}
