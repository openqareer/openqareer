import { useState, type FormEvent, type ReactNode } from 'react';
import type { ResumeExperienceInput } from '../../resume/resumeTypes';
import { Button, Icon, Link } from '../kit';
import { buildNodePath } from '../routes';
import { ExperienceDelete } from './ExperienceDelete';
import { Similar, useEditor } from './ExperienceEditScreen';
import {
  CityField,
  FormatField,
  PeriodFields,
  SkillsField,
  TeamField,
  TextField,
  type FieldsProps,
} from './ExperienceFields';
import { formOf } from './experienceForm';
import { useNewEntry } from './ExperienceNewScreen';
import { DescriptionField, ResultsField } from './ExperienceTexts';
import './my-experience-sheets.css';

const SAVED = 'Место работы сохранено';

interface FormProps extends FieldsProps {
  readonly label: string;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onSubmit: (event: FormEvent) => void;
  readonly children?: ReactNode;
}

/** Поля в порядке макета g09; на 390 у того же набора свой экран. */
function PlaceForm({ label, busy, error, onSubmit, children, ...fields }: FormProps) {
  const { form, errors, onChange } = fields;
  return (
    <form className="pf-form mx-place mx-edit" aria-label={label} noValidate onSubmit={onSubmit}>
      <div className="pf-two">
        <TextField
          id="po"
          label="Должность"
          value={form.title}
          error={errors.title}
          onChange={(title) => onChange({ title })}
        />
        <TextField
          id="co"
          label="Компания"
          value={form.employer}
          error={errors.employer}
          onChange={(employer) => onChange({ employer })}
        />
      </div>
      <PeriodFields {...fields} />
      <div className="pf-two">
        <CityField {...fields} />
        <FormatField form={form} onChange={onChange} />
      </div>
      <TeamField {...fields} />
      <DescriptionField {...fields} />
      <ResultsField form={form} onChange={onChange} />
      <SkillsField form={form} onChange={onChange} addButton />
      {error ? (
        <p className="li-err" role="alert">
          <Icon name="warn" />
          {error}
        </p>
      ) : null}
      <div className="mx-place-acts">
        <Button type="submit" variant="primary" busy={busy}>
          Сохранить место работы
        </Button>
        <Link className="btn is-quiet" to={buildNodePath('s01')}>
          Отменить
        </Link>
      </div>
      {children}
    </form>
  );
}

interface EditProps {
  readonly entry: ResumeExperienceInput;
  readonly statements: ReadonlyMap<string, string>;
}

export function PlaceEdit({ entry, statements }: EditProps) {
  // Значения на момент открытия: профиль под формой может перечитаться.
  const [opened] = useState(() => ({ entry, initial: formOf(entry, statements) }));
  const { form, errors, change, submit, busy, error, pending } = useEditor(opened, SAVED);
  if (pending.length > 0) return <Similar proposals={pending} />;
  return (
    <PlaceForm
      label={`Правка: ${opened.entry.title}`}
      form={form}
      errors={errors}
      onChange={change}
      busy={busy}
      error={error}
      onSubmit={submit}
    >
      <ExperienceDelete entry={opened.entry} />
    </PlaceForm>
  );
}

export function PlaceNew() {
  const { form, errors, busy, error, change, submit } = useNewEntry(SAVED);
  return (
    <PlaceForm
      label="Новое место работы"
      form={form}
      errors={errors}
      onChange={change}
      busy={busy}
      error={error}
      onSubmit={submit}
    />
  );
}
