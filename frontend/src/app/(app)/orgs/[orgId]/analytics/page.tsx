'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { analyticsService, projectService, type AnalyticsKind } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { formatDate, humanize } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { Card, CardHeader, StatCard, ProgressBar } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select } from '@/components/ui/input';
import { Table, Td, Th, THead, Tr } from '@/components/data/table';
import { QueryState } from '@/components/feedback/states';

/* eslint-disable @typescript-eslint/no-explicit-any */
function useAnalytics(kind: AnalyticsKind, projectId: string) {
  const { orgId } = useOrg();
  return useQuery({ queryKey: ['analytics', orgId, kind, projectId], queryFn: () => analyticsService.get<any>(orgId, kind, projectId || undefined) });
}
const HEALTH: Record<string, 'success' | 'warning' | 'danger' | 'neutral'> = { ON_TRACK: 'success', AT_RISK: 'warning', OFF_TRACK: 'danger', NO_DATA: 'neutral' };
const LOAD: Record<string, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = { IDLE: 'neutral', LOW: 'info', BALANCED: 'success', HIGH: 'warning', OVERLOADED: 'danger' };

function Inner() {
  const { orgId } = useOrg();
  const [projectId, setProjectId] = useState('');
  const projects = useQuery({ queryKey: ['projects', orgId, 'all'], queryFn: () => projectService.list(orgId, { pageSize: 100 }) });
  const health = useAnalytics('project-health', projectId);
  const workload = useAnalytics('workload', projectId);
  const cycle = useAnalytics('cycle-time', projectId);
  const delivery = useAnalytics('delivery', projectId);
  const overdue = useAnalytics('overdue', projectId);
  const productivity = useAnalytics('productivity', projectId);
  return (
    <>
      <PageHeader
        title="Analytics"
        description="Computed live by the FastAPI analytics service from your organization's data."
        actions={
          <Select aria-label="Project scope" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-56">
            <option value="">All projects</option>
            {projects.data?.data.map((p) => <option key={p.id} value={p.id}>{p.key} - {p.name}</option>)}
          </Select>
        }
      />
      <div className="space-y-6">
        <QueryState query={delivery}>
          {(d) => (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Completed (90 days)" value={d.completed} />
              <StatCard label="On-time rate" value={Math.round(d.onTimeRate * 100) + '%'} hint={d.onTime + ' on time, ' + d.late + ' late'} tone={d.onTimeRate >= 0.8 ? 'success' : 'warning'} />
              <StatCard label="Avg lateness" value={d.averageLatenessHours != null ? d.averageLatenessHours + ' h' : '-'} />
              <QueryState query={cycle}>{(c) => <StatCard label="Median cycle time" value={c.cycleTimeHours.median != null ? c.cycleTimeHours.median + ' h' : '-'} hint={'p85 ' + (c.cycleTimeHours.p85 ?? '-') + ' h'} />}</QueryState>
            </div>
          )}
        </QueryState>
        <Card>
          <CardHeader title="Project health" description="Score = 100 - 40 x overdue ratio - 20 x blocked ratio - 40 x schedule slip" />
          <QueryState query={health}>
            {(h) => (
              <Table>
                <THead><tr><Th>Project</Th><Th>Score</Th><Th>Health</Th><Th className="w-48">Completion</Th><Th>Overdue</Th><Th>Blocked</Th><Th>Signals</Th></tr></THead>
                <tbody>
                  {h.projects.map((p: any) => (
                    <Tr key={p.projectId}>
                      <Td className="font-medium">{p.key} {p.name}</Td>
                      <Td className="text-lg font-semibold tabular-nums">{p.healthScore ?? '-'}</Td>
                      <Td><Badge tone={HEALTH[p.health]}>{humanize(p.health)}</Badge></Td>
                      <Td><ProgressBar value={p.completionRate * 100} /></Td>
                      <Td>{p.overdueTasks}</Td>
                      <Td>{p.blockedTasks}</Td>
                      <Td className="text-xs text-muted">{p.reasons.join('; ') || '-'}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </QueryState>
        </Card>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Team workload" description="Utilization = open estimated hours / weekly capacity" />
            <QueryState query={workload}>
              {(w) => (
                <Table>
                  <THead><tr><Th>Member</Th><Th>Open</Th><Th>Overdue</Th><Th>Hours</Th><Th>Load</Th></tr></THead>
                  <tbody>
                    {w.members.map((m: any) => (
                      <Tr key={m.userId}><Td>{m.name}</Td><Td>{m.openTasks}</Td><Td>{m.overdue}</Td><Td>{m.openEstimateHours}</Td><Td><Badge tone={LOAD[m.loadLevel]}>{humanize(m.loadLevel)}</Badge></Td></Tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </QueryState>
          </Card>
          <Card>
            <CardHeader title="Overdue tasks" />
            <QueryState query={overdue}>
              {(o) => (
                <div className="p-5">
                  <p className="mb-3 text-2xl font-semibold">{o.total} overdue</p>
                  <ul className="space-y-1 text-sm">
                    {Object.entries(o.aging as Record<string, number>).map(([k, v]) => (<li key={k} className="flex justify-between"><span className="text-muted">{k}</span><span className="tabular-nums">{v}</span></li>))}
                  </ul>
                  <p className="mt-4 text-xs font-semibold text-muted uppercase">By priority</p>
                  <ul className="mt-1 flex flex-wrap gap-2">{Object.entries(o.byPriority as Record<string, number>).map(([k, v]) => <li key={k}><Badge>{humanize(k)}: {v}</Badge></li>)}</ul>
                </div>
              )}
            </QueryState>
          </Card>
          <Card>
            <CardHeader title="Weekly throughput" />
            <QueryState query={delivery}>
              {(d) => (
                <ul className="space-y-2 p-5 text-sm">
                  {d.weeklyThroughput.length === 0 && <li className="text-muted">No completions in the window.</li>}
                  {d.weeklyThroughput.map((w: any) => {
                    const max = Math.max(...d.weeklyThroughput.map((x: any) => x.completed));
                    return (<li key={w.week} className="flex items-center gap-3"><span className="w-20 font-mono text-xs text-muted">{w.week}</span><ProgressBar value={(w.completed / max) * 100} className="flex-1" label={w.week} /><span className="w-6 text-right">{w.completed}</span></li>);
                  })}
                </ul>
              )}
            </QueryState>
          </Card>
          <Card>
            <CardHeader title="Productivity" description="Throughput per week and on-time rate per member" />
            <QueryState query={productivity}>
              {(p) => (
                <Table>
                  <THead><tr><Th>Member</Th><Th>Completed</Th><Th>Per week</Th><Th>Avg cycle</Th><Th>On time</Th></tr></THead>
                  <tbody>{p.members.map((m: any) => (<Tr key={m.userId}><Td>{m.name}</Td><Td>{m.completed}</Td><Td>{m.throughputPerWeek}</Td><Td>{m.avgCycleTimeHours ?? '-'} h</Td><Td>{Math.round(m.onTimeRate * 100)}%</Td></Tr>))}</tbody>
                </Table>
              )}
            </QueryState>
          </Card>
        </div>
        <p className="text-xs text-muted">As of {formatDate(new Date())}.</p>
      </div>
    </>
  );
}

export default function AnalyticsPage() {
  return <RequireOrg permission="analytics:read"><Inner /></RequireOrg>;
}
