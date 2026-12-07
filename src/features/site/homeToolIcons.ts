import type React from 'react';
import {
  Calculator,
  ChatCircleText,
  FileText,
  Globe,
  ListBullets,
  Target,
} from '@phosphor-icons/react';
import type { ToolIcon } from './landingHomeContent';

/** Phosphor icon of each home tool card; the landing and /about draw the same cards. */
export const TOOL_ICONS: Record<ToolIcon, React.ElementType> = {
  list: ListBullets,
  calc: Calculator,
  target: Target,
  doc: FileText,
  chat: ChatCircleText,
  globe: Globe,
};
