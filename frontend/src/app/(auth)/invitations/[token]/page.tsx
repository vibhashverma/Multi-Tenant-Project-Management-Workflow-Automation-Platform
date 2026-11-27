import type { Metadata } from 'next';
import { AcceptInvitation } from '@/features/auth/accept-invitation';

export const metadata: Metadata = { title: 'Accept invitation' };

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <AcceptInvitation token={token} />;
}
