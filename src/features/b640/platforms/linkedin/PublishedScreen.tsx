import type { SectionProps } from '../../sections';
import { DeskPage } from './desk/DeskPage';
import { PostsDesk } from './desk/PostsDesk';
import './linkedin.css';

/** Узел a03p: «Публикации» и «Посты» — один список (linkedin.html). */
export function PublishedScreen({ node }: SectionProps) {
  return (
    <DeskPage node={node} tab="posts">
      <PostsDesk />
    </DeskPage>
  );
}
