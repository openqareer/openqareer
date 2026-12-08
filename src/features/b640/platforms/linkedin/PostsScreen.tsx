import type { SectionProps } from '../../sections';
import { DeskPage } from './desk/DeskPage';
import { PostsDesk } from './desk/PostsDesk';
import './linkedin.css';

/** Узел a03b: список постов по 20, черновик, «Стратегия» и «Новый пост». */
export function PostsScreen({ node }: SectionProps) {
  return (
    <DeskPage node={node} tab="posts">
      <PostsDesk />
    </DeskPage>
  );
}
