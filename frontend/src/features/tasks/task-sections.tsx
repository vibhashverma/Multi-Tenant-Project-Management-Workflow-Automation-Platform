'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Paperclip, Plus, Trash2, Upload } from 'lucide-react';
import { ATTACHMENT_LIMITS } from '@worksphere/shared';
import { taskService } from '@/services';
import { useOrg } from '@/hooks/use-org';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/providers/toast-provider';
import { errorMessage } from '@/lib/api';
import { formatBytes, formatDateTime, timeAgo } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Avatar } from '@/components/ui/avatar';
import { FormError } from '@/components/forms/form-field';
import { EmptyState, QueryState } from '@/components/feedback/states';
import { ActivityList } from '@/features/activity/activity-feed';

export function Subtasks({ taskId, canEdit }: { taskId: string; canEdit: boolean }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const key = ['task', orgId, taskId, 'subtasks'];
  const q = useQuery({ queryKey: key, queryFn: () => taskService.subtasks(orgId, taskId) });
  const refresh = () => (qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ['task', orgId, taskId, 'activity'] }));
  const onError = (e: unknown) => toast.error('Subtask update failed', errorMessage(e));
  const add = useMutation({ mutationFn: () => taskService.createSubtask(orgId, taskId, title.trim()), onSuccess: () => (setTitle(''), refresh()), onError });
  const toggle = useMutation({ mutationFn: (v: { id: string; done: boolean }) => taskService.updateSubtask(orgId, taskId, v.id, { isCompleted: v.done }), onSuccess: refresh, onError });
  const remove = useMutation({ mutationFn: (id: string) => taskService.deleteSubtask(orgId, taskId, id), onSuccess: refresh, onError });
  const done = q.data?.filter((s) => s.isCompleted).length ?? 0;

  return (
    <Card>
      <CardHeader title="Subtasks" description={q.data?.length ? `${done} of ${q.data.length} complete` : undefined} />
      <QueryState query={q} loading={<div className="p-4 text-sm text-muted">Loading…</div>}>
        {(items) => (
          <ul className="divide-y divide-border">
            {items.length === 0 && <li className="px-5 py-3 text-sm text-muted">No subtasks.</li>}
            {items.map((s) => (
              <li key={s.id} className="group flex items-center gap-3 px-5 py-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--accent)]"
                  checked={s.isCompleted}
                  disabled={!canEdit}
                  onChange={(e) => toggle.mutate({ id: s.id, done: e.target.checked })}
                  aria-label={`Mark “${s.title}” ${s.isCompleted ? 'incomplete' : 'complete'}`}
                />
                <span className={`flex-1 text-sm ${s.isCompleted ? 'text-muted line-through' : ''}`}>{s.title}</span>
                {canEdit && (
                  <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(s.id)} aria-label={`Delete subtask ${s.title}`} className="opacity-60 group-hover:opacity-100">
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {canEdit && (
        <form
          className="flex gap-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) add.mutate();
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a subtask" aria-label="New subtask title" maxLength={200} />
          <Button type="submit" variant="secondary" disabled={!title.trim()} loading={add.isPending}>
            <Plus className="size-4" /> Add
          </Button>
        </form>
      )}
    </Card>
  );
}

export function Comments({ taskId, canComment }: { taskId: string; canComment: boolean }) {
  const { orgId } = useOrg();
  const { user } = useAuth();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const key = ['task', orgId, taskId, 'comments'];
  const q = useQuery({ queryKey: key, queryFn: () => taskService.comments(orgId, taskId) });
  const refresh = () => (qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ['task', orgId, taskId, 'activity'] }));
  const add = useMutation({ mutationFn: () => taskService.addComment(orgId, taskId, body.trim()), onSuccess: () => (setBody(''), refresh()) });
  const remove = useMutation({ mutationFn: (id: string) => taskService.deleteComment(orgId, taskId, id), onSuccess: refresh });

  return (
    <Card>
      <CardHeader title="Comments" />
      <QueryState query={q} loading={<div className="p-4 text-sm text-muted">Loading…</div>}>
        {(r) => (
          <ul className="divide-y divide-border" aria-live="polite">
            {r.data.length === 0 && <li className="px-5 py-3 text-sm text-muted">No comments yet.</li>}
            {r.data.map((c) => (
              <li key={c.id} className="flex gap-3 px-5 py-3" data-testid="comment">
                <Avatar name={c.author.name} id={c.author.id} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted">
                    <span className="font-medium text-foreground">{c.author.name}</span> · <time title={formatDateTime(c.createdAt)}>{timeAgo(c.createdAt)}</time>
                    {c.editedAt && ' · edited'}
                  </p>
                  <p className="mt-1 text-sm whitespace-pre-wrap">{c.body}</p>
                </div>
                {c.author.id === user?.id && (
                  <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(c.id)} aria-label="Delete comment">
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {canComment && (
        <form
          className="space-y-2 border-t border-border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) add.mutate();
          }}
        >
          <FormError message={add.error ? errorMessage(add.error) : null} />
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} placeholder="Write a comment…" aria-label="Comment" maxLength={10000} />
          <div className="flex justify-end">
            <Button type="submit" disabled={!body.trim()} loading={add.isPending}>
              Comment
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

export function Attachments({ taskId, canUpload }: { taskId: string; canUpload: boolean }) {
  const { orgId } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const key = ['task', orgId, taskId, 'attachments'];
  const q = useQuery({ queryKey: key, queryFn: () => taskService.attachments(orgId, taskId) });
  const upload = useMutation({
    mutationFn: (file: File) => taskService.upload(orgId, taskId, file),
    onSuccess: (a) => (qc.invalidateQueries({ queryKey: key }), toast.success('File attached', a.fileName)),
    onError: (e) => toast.error('Upload failed', errorMessage(e)),
  });
  const remove = useMutation({ mutationFn: (id: string) => taskService.deleteAttachment(orgId, taskId, id), onSuccess: () => qc.invalidateQueries({ queryKey: key }), onError: (e) => toast.error('Delete failed', errorMessage(e)) });
  const download = async (id: string) => {
    try {
      const { url } = await taskService.downloadUrl(orgId, taskId, id);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      toast.error('Download failed', errorMessage(e));
    }
  };
  const onFile = (f?: File) => {
    if (!f) return;
    if (f.size > ATTACHMENT_LIMITS.maxBytes) return toast.error('File too large', 'The limit is 10 MB.');
    if (!(ATTACHMENT_LIMITS.allowedContentTypes as readonly string[]).includes(f.type)) return toast.error('File type not allowed', f.type || 'unknown type');
    upload.mutate(f);
  };

  return (
    <Card>
      <CardHeader
        title="Attachments"
        actions={
          canUpload && (
            <>
              <input ref={input} type="file" className="sr-only" aria-label="Choose file to attach" accept={ATTACHMENT_LIMITS.allowedContentTypes.join(',')} onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
              <Button variant="secondary" size="sm" onClick={() => input.current?.click()} loading={upload.isPending}>
                <Upload className="size-4" /> Upload
              </Button>
            </>
          )
        }
      />
      <QueryState query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState icon={<Paperclip className="size-5" />} title="No attachments" description="Images, PDFs, text and Office files up to 10 MB." />} loading={<div className="p-4 text-sm text-muted">Loading…</div>}>
        {(items) => (
          <ul className="divide-y divide-border">
            {items.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
                <Paperclip className="size-4 text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate">{a.fileName}</span>
                <span className="text-xs text-muted">
                  {formatBytes(a.sizeBytes)} · {a.uploader.name}
                </span>
                <Button variant="ghost" size="icon-sm" onClick={() => download(a.id)} aria-label={`Download ${a.fileName}`}>
                  <Download className="size-4" />
                </Button>
                {canUpload && (
                  <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(a.id)} aria-label={`Delete ${a.fileName}`}>
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </Card>
  );
}

export function TaskHistory({ taskId }: { taskId: string }) {
  const { orgId } = useOrg();
  const q = useQuery({ queryKey: ['task', orgId, taskId, 'activity'], queryFn: () => taskService.activity(orgId, taskId) });
  return (
    <Card>
      <CardHeader title="History" description="Every change, including rejected stale updates" />
      <QueryState query={q} isEmpty={(d) => d.length === 0} empty={<EmptyState title="No history" />}>
        {(events) => <ActivityList events={events} showContext={false} />}
      </QueryState>
    </Card>
  );
}
