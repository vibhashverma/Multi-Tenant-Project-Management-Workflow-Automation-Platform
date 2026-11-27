'use client';

import { useProject } from '@/features/projects/use-project';
import { KanbanBoard } from '@/features/tasks/kanban-board';

export default function BoardPage() {
  const { project } = useProject();
  return project ? <KanbanBoard project={project} /> : null;
}
