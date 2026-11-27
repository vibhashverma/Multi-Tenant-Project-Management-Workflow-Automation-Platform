'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useProject } from '@/features/projects/use-project';
import { TaskTable } from '@/features/tasks/task-table';
import { CreateTaskDialog } from '@/features/tasks/task-form';
import { Button } from '@/components/ui/button';

export default function ListPage() {
  const { project } = useProject();
  const [creating, setCreating] = useState(false);
  if (!project) return null;
  const add = project.viewer.canContribute && (
    <Button onClick={() => setCreating(true)}>
      <Plus className="size-4" /> New task
    </Button>
  );
  return (
    <>
      <div className="mb-4 flex justify-end">{add}</div>
      <TaskTable projectId={project.id} emptyAction={add} />
      <CreateTaskDialog open={creating} onClose={() => setCreating(false)} project={project} />
    </>
  );
}
