'use client';

import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useQueryClient } from '@tanstack/react-query';
import { REALTIME_EVENTS } from '@worksphere/shared';
import { getAccessToken, onAccessTokenChange, refreshSession } from '@/lib/api';

let socket: Socket | null = null;

function getSocket(): Socket | null {
  const token = getAccessToken();
  if (!token) return null;
  if (!socket) {
    const url = process.env.NEXT_PUBLIC_REALTIME_URL || undefined; // same origin in production
    socket = io(url ?? '', { path: '/socket.io', auth: (cb) => cb({ token: getAccessToken() }), transports: ['websocket', 'polling'] });
    // Access tokens expire every 15 min: refresh and reconnect on auth errors.
    socket.on('connect_error', async (err) => {
      if (err.message === 'unauthorized' && (await refreshSession())) socket?.connect();
    });
    onAccessTokenChange((t) => {
      if (!t) {
        socket?.disconnect();
        socket = null;
      }
    });
  }
  return socket;
}

/**
 * Subscribe to live updates for an organization or project. Incoming events
 * invalidate the affected TanStack Query caches so lists, boards and task
 * pages refresh without polling. The server authorises every subscription.
 */
export function useRealtime(organizationId: string | undefined, projectId?: string) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!organizationId) return;
    const s = getSocket();
    if (!s) return;
    const sub = () => s.emit('subscribe', { organizationId, projectId });
    if (s.connected) sub();
    s.on('connect', sub);

    const onTask = (p: { projectId?: string; task?: { id: string }; taskId?: string }) => {
      void qc.invalidateQueries({ queryKey: ['tasks', organizationId] });
      void qc.invalidateQueries({ queryKey: ['projects', organizationId] });
      const id = p.task?.id ?? p.taskId;
      if (id) void qc.invalidateQueries({ queryKey: ['task', organizationId, id] });
    };
    const onComment = (p: { taskId: string }) => void qc.invalidateQueries({ queryKey: ['task', organizationId, p.taskId] });
    const onNotification = () => void qc.invalidateQueries({ queryKey: ['notifications', organizationId] });
    s.on(REALTIME_EVENTS.TASK_CREATED, onTask);
    s.on(REALTIME_EVENTS.TASK_UPDATED, onTask);
    s.on(REALTIME_EVENTS.TASK_DELETED, onTask);
    s.on(REALTIME_EVENTS.PROJECT_UPDATED, onTask);
    s.on(REALTIME_EVENTS.COMMENT_CREATED, onComment);
    s.on(REALTIME_EVENTS.NOTIFICATION_CREATED, onNotification);
    return () => {
      s.emit('unsubscribe', { organizationId, projectId });
      s.off('connect', sub);
      s.off(REALTIME_EVENTS.TASK_CREATED, onTask);
      s.off(REALTIME_EVENTS.TASK_UPDATED, onTask);
      s.off(REALTIME_EVENTS.TASK_DELETED, onTask);
      s.off(REALTIME_EVENTS.PROJECT_UPDATED, onTask);
      s.off(REALTIME_EVENTS.COMMENT_CREATED, onComment);
      s.off(REALTIME_EVENTS.NOTIFICATION_CREATED, onNotification);
    };
  }, [organizationId, projectId, qc]);
}
