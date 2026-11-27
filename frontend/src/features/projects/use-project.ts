'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { projectService } from '@/services';
import { useOrg } from '@/hooks/use-org';

export function useProject() {
  const { orgId } = useOrg();
  const { projectId } = useParams<{ projectId: string }>();
  const query = useQuery({ queryKey: ['projects', orgId, 'detail', projectId], queryFn: () => projectService.get(orgId, projectId) });
  return { orgId, projectId, query, project: query.data };
}
