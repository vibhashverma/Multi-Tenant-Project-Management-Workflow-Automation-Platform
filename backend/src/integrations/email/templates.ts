import { env } from '../../config/env';

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, bodyHtml: string, cta?: { label: string; url: string }) {
  const button = cta
    ? `<p style="margin:24px 0"><a href="${escape(cta.url)}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escape(cta.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a;max-width:560px;margin:0 auto;padding:24px">
<p style="font-weight:700;color:#4f46e5;margin:0 0 16px">WorkSphere</p>
<h1 style="font-size:20px;margin:0 0 12px">${escape(title)}</h1>${bodyHtml}${button}
<p style="color:#64748b;font-size:12px;margin-top:32px">You received this e-mail because of activity in WorkSphere. Manage e-mail preferences in Notification settings.</p>
</body></html>`;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function invitationEmail(p: { organizationName: string; inviterName: string; role: string; token: string }): RenderedEmail {
  const url = `${env.FRONTEND_URL}/invitations/${encodeURIComponent(p.token)}`;
  const subject = `${p.inviterName} invited you to ${p.organizationName} on WorkSphere`;
  return {
    subject,
    text: `${p.inviterName} invited you to join ${p.organizationName} as ${p.role}.\n\nAccept the invitation: ${url}\n\nThis link expires in 7 days.`,
    html: layout(
      subject,
      `<p>${escape(p.inviterName)} invited you to join <strong>${escape(p.organizationName)}</strong> as <strong>${escape(p.role)}</strong>.</p><p>This link expires in 7 days.</p>`,
      { label: 'Accept invitation', url },
    ),
  };
}

export function passwordResetEmail(p: { name: string; token: string }): RenderedEmail {
  const url = `${env.FRONTEND_URL}/reset-password?token=${encodeURIComponent(p.token)}`;
  return {
    subject: 'Reset your WorkSphere password',
    text: `Hi ${p.name},\n\nReset your password: ${url}\n\nThe link expires in 1 hour. If you did not request this, ignore this e-mail.`,
    html: layout(
      'Reset your password',
      `<p>Hi ${escape(p.name)},</p><p>The link below expires in 1 hour. If you did not request a reset, you can ignore this e-mail.</p>`,
      { label: 'Reset password', url },
    ),
  };
}

/** Task assignment, reminders and other notifications share one template keyed by the notification itself. */
export function notificationEmail(p: { title: string; body?: string | null; link?: string | null }): RenderedEmail {
  const url = p.link ? `${env.FRONTEND_URL}${p.link}` : env.FRONTEND_URL;
  return {
    subject: p.title,
    text: `${p.title}\n\n${p.body ?? ''}\n\nOpen in WorkSphere: ${url}`,
    html: layout(p.title, p.body ? `<p>${escape(p.body)}</p>` : '', { label: 'Open in WorkSphere', url }),
  };
}
