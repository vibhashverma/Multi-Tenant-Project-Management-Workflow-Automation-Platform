'use client';

import { useProject } from '@/features/projects/use-project';
import { ProjectActivity } from '@/features/activity/activity-feed';

export default function ProjectActivityPage() {
  const { project } = useProject();
  return project ? <ProjectActivity projectId={project.id} limit={50} paginate /> : null;
}
