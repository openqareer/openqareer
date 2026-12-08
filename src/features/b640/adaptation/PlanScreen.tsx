import { useState } from 'react';
import type {
  CareerDiaryAdaptationStageView,
  CareerDiaryAdaptationStepId,
  CareerDiaryAdaptationTask,
} from '../../../../shared/careerDiaryCards';
import { Button } from '../kit/Button';
import { Icon } from '../kit/Icon';
import { InfoTip } from '../kit/InfoTip';
import { useIsMobile } from '../kit/useMediaQuery';
import { buildNodePath, type B640Node } from '../routes';
import { Link } from '../shell/Link';
import { useScreenChrome } from '../shell/ShellContext';
import './planLayout.css';
import {
  dayHeading,
  dayLabel,
  probationLine,
  PROGRESS_TAG,
  stageSub,
  stageTitle,
  STEP_TITLE,
  stepSub,
  stepTag,
  taskWhen,
} from './adaptationModel';
import { AddTaskDialog } from './AddTaskDialog';
import { AdaptationGate, type AdaptationActions } from './AdaptationGate';
import { getDay30 } from './checkpointsApi';
import { useCheckpoint } from './useCheckpoint';
import { useTaskRecords } from './useTaskRecords';
import type { AdaptationData } from './useAdaptation';

/** Узел экрана шага; шаг без готового экрана в списке не показывается. */
const STEP_NODE: Readonly<Partial<Record<CareerDiaryAdaptationStepId, string>>> = {
  before_start: 'd01a',
  first_two_weeks: 'd01b',
  first_meeting: 'd01c',
  people_map: 'd01d',
  day_30_check: 'd01e',
  settling: 'd01f',
};
const STEP_CLASS = { done: 'done', active: 'now', ahead: '' } as const;

function TaskItem({
  task,
  onToggle,
  recordedOn,
}: {
  readonly task: CareerDiaryAdaptationTask;
  readonly onToggle: (id: string, completed: boolean) => void;
  readonly recordedOn?: string;
}) {
  return (
    <li className={task.completed ? 'dn-task is-done' : 'dn-task'}>
      <button
        className="icon-btn"
        type="button"
        aria-pressed={task.completed}
        aria-label={`Готово: ${task.title}`}
        onClick={() => onToggle(task.id, !task.completed)}
      >
        <Icon name={task.completed ? 'checkc' : 'circle'} />
      </button>
      <span>
        <span className="dn-text">{task.title}</span>
        <span className="row-sub">
          <span className="only-desk"> · </span>
          {taskWhen(task).replace(' · ', '')}
        </span>
      </span>
      {recordedOn && task.goalId ? (
        <Link
          className="icon-btn dn-record"
          to={buildNodePath('d02a', { goalId: task.goalId })}
          aria-label={`Запись: ${dayLabel(recordedOn)}`}
        >
          <Icon name="note" />
        </Link>
      ) : null}
    </li>
  );
}

function Stage({
  stage,
  onToggle,
  records,
}: {
  readonly stage: CareerDiaryAdaptationStageView;
  readonly onToggle: (id: string, completed: boolean) => void;
  readonly records: ReadonlyMap<string, string>;
}) {
  const [tone, text] = PROGRESS_TAG[stage.status];
  const title = stageTitle(stage);
  return (
    <li className={`step ${STEP_CLASS[stage.status]}`.trim()}>
      <span className="step-title">{title}</span>
      <span className="step-sub">{stageSub(stage)}</span>
      <span className={`tag ${tone}`.trim()}>{text}</span>
      <ul className="dn-tasks" aria-label={`Задачи: ${title}`}>
        {stage.tasks.map((task) => (
          <TaskItem
            key={task.id}
            task={task}
            onToggle={onToggle}
            recordedOn={task.goalId ? records.get(task.goalId) : undefined}
          />
        ))}
      </ul>
    </li>
  );
}

function Steps({ data }: { readonly data: AdaptationData }) {
  const day30 = useCheckpoint(data.workplace.id, getDay30).data;
  const check = day30.state === 'ready' ? day30.value : null;
  const shown = data.view.steps.filter((step) => STEP_NODE[step.id]);
  return (
    <section className="mod" aria-labelledby="pl-subs">
      <h3 className="mod-title" id="pl-subs">
        Адаптация по шагам
      </h3>
      <ul className="rows">
        {shown.map((step) => {
          const [tone, text] = stepTag(step, check);
          return (
            <li className="row" key={step.id}>
              <div>
                <Link className="row-title" to={buildNodePath(STEP_NODE[step.id]!)}>
                  {STEP_TITLE[step.id]}
                </Link>
                <div className="row-sub">{stepSub(step, data.view, data.people, check)}</div>
              </div>
              <span className={`tag ${tone}`.trim()}>{text}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function LeadActions({
  goalId,
  onAdd,
}: {
  readonly goalId: string | null;
  readonly onAdd: () => void;
}) {
  return (
    <div className="actions">
      {goalId ? (
        <Link className="btn is-primary" to={buildNodePath('d02a', { goalId })}>
          <Icon name="plus" />
          Внести замер
        </Link>
      ) : null}
      <Button variant={goalId ? undefined : 'primary'} icon="plus" onClick={onAdd}>
        Добавить задачу
      </Button>
    </div>
  );
}

function Stages({
  stages,
  onToggle,
}: {
  readonly stages: readonly CareerDiaryAdaptationStageView[];
  readonly onToggle: (id: string, completed: boolean) => void;
}) {
  // Ссылка на запись есть в макете 390; широкий экран не меняется.
  const records = useTaskRecords(useIsMobile());
  return (
    <div className="pl-body">
      <ol className="steps dn-plan">
        {stages
          .filter((stage) => stage.stage !== 'prep')
          .map((stage) => (
            <Stage key={stage.stage} stage={stage} onToggle={onToggle} records={records} />
          ))}
      </ol>
    </div>
  );
}

function Lead({
  data,
  actions,
}: {
  readonly data: AdaptationData;
  readonly actions: AdaptationActions;
}) {
  const [adding, setAdding] = useState(false);
  // Как у макета d01 (`data-mtight`).
  useScreenChrome({ rootData: { mtight: '1' } });
  const mobile = useIsMobile();
  const { view, workplace } = data;
  const day = dayHeading(view.dayNumber, view.stages);
  const heading = mobile ? day.replace(': цель — ', '. Цель: ') : day;
  const probation = probationLine(view);
  const goalId = view.stages.find((stage) => stage.status === 'active')?.goalId ?? null;
  return (
    <section className="lead pl-lead" aria-labelledby="pl-title">
      <div className="pl-top">
        <div className="lead-head">
          <h2 className="lead-title is-long" id="pl-title">
            {heading}
          </h2>
          {probation ? <InfoTip label="Испытательный срок" text={probation} /> : null}
        </div>
        <p className="lead-sub">{`${workplace.company} · ${workplace.title} · с ${dayLabel(view.startDate)}`}</p>
        <LeadActions goalId={goalId} onAdd={() => setAdding(true)} />
      </div>
      <Stages stages={view.stages} onToggle={(id, done) => void actions.toggleTask(id, done)} />
      <AddTaskDialog
        open={adding}
        startDate={view.startDate}
        onClose={() => setAdding(false)}
        onAdd={actions.addTask}
      />
    </section>
  );
}

/** Экран d01 «План адаптации 30-60-90»: этапы с задачами и шесть шагов со сводкой. */
export function PlanScreen({ node }: { readonly node: B640Node }) {
  return (
    <AdaptationGate node={node}>
      {(data, actions) => (
        <>
          <Lead data={data} actions={actions} />
          <Steps data={data} />
        </>
      )}
    </AdaptationGate>
  );
}
