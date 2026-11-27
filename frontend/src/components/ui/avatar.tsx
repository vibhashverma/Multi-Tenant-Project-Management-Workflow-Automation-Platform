import { cn, initials } from '@/lib/utils';

const palette = ['bg-indigo-500', 'bg-sky-500', 'bg-emerald-500', 'bg-amber-500', 'bg-rose-500', 'bg-violet-500', 'bg-teal-500', 'bg-fuchsia-500'];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export function Avatar({ name, id, size = 'md', className }: { name?: string | null; id?: string; size?: 'xs' | 'sm' | 'md'; className?: string }) {
  const sz = { xs: 'size-5 text-[10px]', sm: 'size-6 text-[11px]', md: 'size-8 text-xs' }[size];
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none', sz, colorFor(id ?? name ?? '?'), className)}
      title={name ?? undefined}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function UserChip({ user, empty = 'Unassigned' }: { user?: { id: string; name: string } | null; empty?: string }) {
  if (!user) return <span className="text-sm text-muted">{empty}</span>;
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-sm">
      <Avatar name={user.name} id={user.id} size="sm" />
      <span className="truncate">{user.name}</span>
    </span>
  );
}
