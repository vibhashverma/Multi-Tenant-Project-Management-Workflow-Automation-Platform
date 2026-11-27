'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { TASK_PRIORITIES, TASK_STATUSES, WORKFLOW_TRIGGERS, type WorkflowTrigger } from '@worksphere/shared';
import { orgService, projectService, workflowService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { errorMessage, fieldErrors } from '@/lib/api';
import { humanize } from '@/lib/utils';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { FormError, FormField } from '@/components/forms/form-field';
import type { WorkflowAction, WorkflowCondition, WorkflowRule } from '@/types/api';

const FIELDS = [
  { value: 'priority', label: 'Priority', options: TASK_PRIORITIES },
  { value: 'status', label: 'Status (current)', options: TASK_STATUSES },
  { value: 'toStatus', label: 'Status changed to', options: TASK_STATUSES },
  { value: 'fromStatus', label: 'Status changed from', options: TASK_STATUSES },
  { value: 'assigneeId', label: 'Assignee' },
  { value: 'title', label: 'Title' },
] as const;
const OPERATORS = [
  { value: 'equals', label: 'is' },
  { value: 'not_equals', label: 'is not' },
  { value: 'contains', label: 'contains' },
  { value: 'is_empty', label: 'is empty' },
  { value: 'is_not_empty', label: 'is set' },
];
const ACTION_TYPES = ['SET_STATUS', 'SET_PRIORITY', 'ASSIGN_USER', 'ADD_COMMENT', 'NOTIFY_USERS'] as const;

function defaultAction(type: WorkflowAction['type']): WorkflowAction {
  switch (type) {
    case 'SET_STATUS':
      return { type, status: 'IN_PROGRESS' };
    case 'SET_PRIORITY':
      return { type, priority: 'HIGH' };
    case 'ASSIGN_USER':
      return { type, userId: '' };
    case 'ADD_COMMENT':
      return { type, body: '' };
    case 'NOTIFY_USERS':
      return { type, target: 'project_managers', message: '' };
  }
}

/** Visual rule builder. The API validates the whole rule again (zod discriminated unions + tenant checks). */
export function RuleForm({ rule }: { rule?: WorkflowRule }) {
  const { orgId, path } = useOrg();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(rule?.name ?? '');
  const [description, setDescription] = useState(rule?.description ?? '');
  const [trigger, setTrigger] = useState<WorkflowTrigger>(rule?.trigger ?? 'TASK_CREATED');
  const [projectId, setProjectId] = useState(rule?.project?.id ?? '');
  const [enabled, setEnabled] = useState(rule?.isEnabled ?? true);
  const [conditions, setConditions] = useState<WorkflowCondition[]>(rule?.conditions ?? []);
  const [actions, setActions] = useState<WorkflowAction[]>(rule?.actions ?? [defaultAction('NOTIFY_USERS')]);
  const projects = useQuery({ queryKey: ['projects', orgId, 'all'], queryFn: () => projectService.list(orgId, { pageSize: 100 }) });
  const members = useQuery({ queryKey: ['members', orgId, 'all'], queryFn: () => orgService.members(orgId, { pageSize: 100 }) });

  const save = useMutation({
    mutationFn: () => {
      const body = { name, description: description || null, trigger, projectId: projectId || null, isEnabled: enabled, conditions, actions };
      return rule ? workflowService.update(orgId, rule.id, body) : workflowService.create(orgId, body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workflows', orgId] });
      toast.success(rule ? 'Rule updated' : 'Rule created');
      router.push(path('/workflows'));
    },
  });
  const errors = fieldErrors(save.error);

  const setCond = (i: number, patch: Partial<WorkflowCondition>) => setConditions((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const setAct = (i: number, a: WorkflowAction) => setActions((as) => as.map((x, j) => (j === i ? a : x)));

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="space-y-6"
    >
      <FormError message={save.isError ? (Object.keys(errors).length ? 'Please fix the highlighted fields.' : errorMessage(save.error)) : null} />
      <Card>
        <CardHeader title="Basics" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <FormField label="Rule name" error={errors.name} required>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Applies to">
            <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">All projects</option>
              {projects.data?.data.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.key} — {p.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Description" className="sm:col-span-2">
            <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <Checkbox label="Enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="When" description="The event that starts the rule" />
        <CardBody>
          <Select aria-label="Trigger" value={trigger} onChange={(e) => setTrigger(e.target.value as WorkflowTrigger)} className="max-w-sm">
            {WORKFLOW_TRIGGERS.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </Select>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="If" description="All conditions must match (leave empty to always run)" actions={<Button variant="secondary" size="sm" onClick={() => setConditions((c) => [...c, { field: 'priority', operator: 'equals', value: 'HIGH' }])}><Plus className="size-4" /> Condition</Button>} />
        <CardBody className="space-y-3">
          {conditions.length === 0 && <p className="text-sm text-muted">No conditions — the rule runs for every {humanize(trigger).toLowerCase()} event.</p>}
          {conditions.map((c, i) => {
            const field = FIELDS.find((f) => f.value === c.field);
            const needsValue = !['is_empty', 'is_not_empty'].includes(c.operator);
            return (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Select aria-label={`Condition ${i + 1} field`} value={c.field} onChange={(e) => setCond(i, { field: e.target.value, value: '' })} className="w-48">
                  {FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </Select>
                <Select aria-label={`Condition ${i + 1} operator`} value={c.operator} onChange={(e) => setCond(i, { operator: e.target.value })} className="w-36">
                  {OPERATORS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                {needsValue &&
                  (field && 'options' in field ? (
                    <Select aria-label={`Condition ${i + 1} value`} value={String(c.value ?? '')} onChange={(e) => setCond(i, { value: e.target.value })} className="w-40">
                      <option value="">Select…</option>
                      {field.options.map((o) => (
                        <option key={o} value={o}>
                          {humanize(o)}
                        </option>
                      ))}
                    </Select>
                  ) : c.field === 'assigneeId' ? (
                    <Select aria-label={`Condition ${i + 1} value`} value={String(c.value ?? '')} onChange={(e) => setCond(i, { value: e.target.value })} className="w-48">
                      <option value="">Select person…</option>
                      {members.data?.data.map((m) => (
                        <option key={m.user.id} value={m.user.id}>
                          {m.user.name}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input aria-label={`Condition ${i + 1} value`} value={String(c.value ?? '')} onChange={(e) => setCond(i, { value: e.target.value })} className="w-56" />
                  ))}
                <Button variant="ghost" size="icon-sm" onClick={() => setConditions((cs) => cs.filter((_, j) => j !== i))} aria-label={`Remove condition ${i + 1}`}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            );
          })}
          {errors.conditions && <p className="text-xs text-danger">{errors.conditions}</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Then" description="Actions run in order, once per event" actions={<Button variant="secondary" size="sm" onClick={() => setActions((a) => [...a, defaultAction('ADD_COMMENT')])}><Plus className="size-4" /> Action</Button>} />
        <CardBody className="space-y-3">
          {actions.map((a, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3">
              <Select aria-label={`Action ${i + 1} type`} value={a.type} onChange={(e) => setAct(i, defaultAction(e.target.value as WorkflowAction['type']))} className="w-44">
                {ACTION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {humanize(t)}
                  </option>
                ))}
              </Select>
              {a.type === 'SET_STATUS' && (
                <Select aria-label="Status" value={a.status} onChange={(e) => setAct(i, { ...a, status: e.target.value as typeof a.status })} className="w-40">
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </Select>
              )}
              {a.type === 'SET_PRIORITY' && (
                <Select aria-label="Priority" value={a.priority} onChange={(e) => setAct(i, { ...a, priority: e.target.value as typeof a.priority })} className="w-40">
                  {TASK_PRIORITIES.map((s) => (
                    <option key={s} value={s}>
                      {humanize(s)}
                    </option>
                  ))}
                </Select>
              )}
              {a.type === 'ASSIGN_USER' && (
                <Select aria-label="Assign to" value={a.userId} onChange={(e) => setAct(i, { ...a, userId: e.target.value })} className="w-52">
                  <option value="">Select person…</option>
                  {members.data?.data.map((m) => (
                    <option key={m.user.id} value={m.user.id}>
                      {m.user.name}
                    </option>
                  ))}
                </Select>
              )}
              {a.type === 'ADD_COMMENT' && <Input aria-label="Comment text" placeholder="Comment text" value={a.body} onChange={(e) => setAct(i, { ...a, body: e.target.value })} className="min-w-56 flex-1" />}
              {a.type === 'NOTIFY_USERS' && (
                <>
                  <Select aria-label="Notify" value={a.target} onChange={(e) => setAct(i, { ...a, target: e.target.value as typeof a.target })} className="w-44">
                    <option value="assignee">Assignee</option>
                    <option value="reporter">Reporter</option>
                    <option value="project_managers">Project managers</option>
                  </Select>
                  <Input aria-label="Notification message" placeholder="Message" value={a.message} onChange={(e) => setAct(i, { ...a, message: e.target.value })} className="min-w-56 flex-1" />
                </>
              )}
              <Button variant="ghost" size="icon-sm" onClick={() => setActions((as) => as.filter((_, j) => j !== i))} aria-label={`Remove action ${i + 1}`} disabled={actions.length === 1}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
          {Object.entries(errors)
            .filter(([k]) => k.startsWith('actions'))
            .map(([k, m]) => (
              <p key={k} className="text-xs text-danger">
                {k}: {m}
              </p>
            ))}
        </CardBody>
      </Card>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => router.push(path('/workflows'))}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          {rule ? 'Save rule' : 'Create rule'}
        </Button>
      </div>
    </form>
  );
}
