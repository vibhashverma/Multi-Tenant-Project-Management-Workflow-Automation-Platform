'use client';

import { PageHeader } from '@/components/layout/page-header';
import { TaskTable } from '@/features/tasks/task-table';

export default function MyTasksPage() {
  return (
    <>
      <PageHeader title="My tasks" description="Everything assigned to you across your projects." />
      <TaskTable mine />
    </>
  );
}
