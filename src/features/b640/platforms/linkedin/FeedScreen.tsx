import type { SectionProps } from '../../sections';
import { CommentsDesk } from './desk/CommentsDesk';
import { DeskPage } from './desk/DeskPage';
import './linkedin.css';

/** Узел a05: новые посты, очередь и отправленные одной страницей (linkedin.html). */
export function FeedScreen({ node }: SectionProps) {
  return (
    <DeskPage node={node} tab="comments">
      <CommentsDesk />
    </DeskPage>
  );
}
