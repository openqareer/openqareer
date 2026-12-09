import { NodeStub } from '../shell/NodeStub';
import type { SectionProps } from '../sections';
import { ApplyScreen } from './ApplyScreen';
import { ChatFormScreen } from './ChatFormScreen';
import { useShell } from '../shell/ShellContext';
import './apply.css';
import './resume.css';
import './resume-stage.css';
import './apply-390.css';
import './hh-sheet-390.css';
import './apply-states-390.css';
import './apply-states2-390.css';
import './apply-states3-390.css';
import { useB640Title } from '../kit/useB640Title';

/** Вход раздела «Отклик»: единый экран отклика (см. ../README.md). */
export default function Section({ node, params }: SectionProps) {
  useB640Title('Отклики');
  const { search } = useShell();
  // o04t: анкета из чата hh.ru — у отправленного отклика, по своему шагу в адресе.
  if (
    node.code === 'o02' &&
    params.responseId &&
    new URLSearchParams(search).get('step') === 'chat'
  )
    return <ChatFormScreen applicationId={params.responseId} />;
  if (node.code === 'o02' && params.responseId)
    return <ApplyScreen responseId={params.responseId} />;
  return <NodeStub node={node} />;
}
