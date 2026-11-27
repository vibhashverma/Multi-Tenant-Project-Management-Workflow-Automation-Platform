'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Mail, Send } from 'lucide-react';
import { ASSIGNABLE_ROLES } from '@worksphere/shared';
import { invitationService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatDate, humanize } from '@/lib/utils';
import { PageHeader } from '@/components/layout/page-header';
import { RequireOrg } from '@/components/layout/guards';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge, RoleBadge } from '@/components/ui/badge';
import { FormError, FormField } from '@/components/forms/form-field';
import { Pagination, Table, Td, Th, THead, Tr } from '@/components/data/table';
import { EmptyState, QueryState } from '@/components/feedback/states';

const schema = z.object({ email: z.string().trim().email('Enter a valid e-mail address'), role: z.enum(['OWNER', 'PROJECT_MANAGER', 'MEMBER', 'AUDITOR']) });
const STATUS_TONE = { PENDING: 'info', ACCEPTED: 'success', REVOKED: 'neutral', EXPIRED: 'warning' } as const;

function InvitationsInner() {
  const { orgId, role } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['invitations', orgId, status, page], queryFn: () => invitationService.list(orgId, { status, page }) });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', role: 'MEMBER' as const } });
  const refresh = () => qc.invalidateQueries({ queryKey: ['invitations', orgId] });
  const invite = useMutation({
    mutationFn: (v: z.infer<typeof schema>) => invitationService.create(orgId, v),
    onSuccess: (inv) => (refresh(), form.reset({ email: '', role: form.getValues('role') }), toast.success('Invitation sent', inv.email)),
  });
  const revoke = useMutation({ mutationFn: (id: string) => invitationService.revoke(orgId, id), onSuccess: () => (refresh(), toast.success('Invitation revoked')), onError: (e) => toast.error('Could not revoke', errorMessage(e)) });
  const resend = useMutation({ mutationFn: (id: string) => invitationService.resend(orgId, id), onSuccess: () => toast.success('Invitation re-sent', 'The previous link no longer works.'), onError: (e) => toast.error('Could not resend', errorMessage(e)) });
  const roles = role ? ASSIGNABLE_ROLES[role] : [];

  return (
    <>
      <PageHeader title="Invitations" description="Invite people by e-mail. Links expire after 7 days and work once." />
      <Card className="mb-6">
        <CardHeader title="Invite someone" />
        <CardBody>
          <form noValidate onSubmit={form.handleSubmit((v) => invite.mutate(v))} className="grid gap-4 sm:grid-cols-[1fr_12rem_auto] sm:items-start">
            <FormField label="E-mail" error={form.formState.errors.email?.message} required>
              <Input type="email" placeholder="name@company.com" {...form.register('email')} />
            </FormField>
            <FormField label="Role">
              <Select {...form.register('role')}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {humanize(r)}
                  </option>
                ))}
              </Select>
            </FormField>
            <Button type="submit" className="sm:mt-6" loading={invite.isPending}>
              <Send className="size-4" /> Send invite
            </Button>
          </form>
          <div className="mt-3">
            <FormError message={invite.error ? errorMessage(invite.error) : null} />
          </div>
        </CardBody>
      </Card>
      <Card>
        <div className="flex border-b border-border p-4">
          <Select aria-label="Filter by status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="w-auto">
            <option value="">All invitations</option>
            {Object.keys(STATUS_TONE).map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
        </div>
        <QueryState query={q} isEmpty={(r) => r.data.length === 0} empty={<EmptyState icon={<Mail className="size-5" />} title="No invitations" />}>
          {(r) => (
            <>
              <Table>
                <THead>
                  <tr>
                    <Th>E-mail</Th>
                    <Th>Role</Th>
                    <Th>Status</Th>
                    <Th>Invited by</Th>
                    <Th>Expires</Th>
                    <Th>
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </THead>
                <tbody>
                  {r.data.map((i) => (
                    <Tr key={i.id}>
                      <Td className="font-medium">{i.email}</Td>
                      <Td>
                        <RoleBadge role={i.role} />
                      </Td>
                      <Td>
                        <Badge tone={STATUS_TONE[i.status]}>{humanize(i.status)}</Badge>
                      </Td>
                      <Td className="text-muted">{i.invitedBy.name}</Td>
                      <Td className="text-muted">{formatDate(i.expiresAt)}</Td>
                      <Td className="text-right whitespace-nowrap">
                        {i.status === 'PENDING' && (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => resend.mutate(i.id)}>
                              Resend
                            </Button>
                            <Button variant="ghost" size="sm" className="text-danger" onClick={() => revoke.mutate(i.id)}>
                              Revoke
                            </Button>
                          </>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
              <Pagination meta={r.meta} onPage={setPage} />
            </>
          )}
        </QueryState>
      </Card>
    </>
  );
}

export default function InvitationsPage() {
  return (
    <RequireOrg permission="invitations:manage">
      <InvitationsInner />
    </RequireOrg>
  );
}
