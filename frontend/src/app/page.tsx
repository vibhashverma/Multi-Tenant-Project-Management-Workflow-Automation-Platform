import Link from 'next/link';
import { BarChart3, Bell, FolderKanban, GitBranch, Lock, ShieldCheck, Users, Workflow } from 'lucide-react';
import { buttonClasses } from '@/components/ui/button';

const features = [
  { icon: FolderKanban, title: 'Projects, milestones & Kanban', body: 'Plan work with milestones, track it on a board or list, and break it down with subtasks.' },
  { icon: Users, title: 'Teams and roles', body: 'Owners, project managers, members and auditors each get exactly the access they need.' },
  { icon: Workflow, title: 'Workflow automation', body: 'Rules that assign, escalate, comment and notify when tasks change — executed exactly once.' },
  { icon: Bell, title: 'Real-time notifications', body: 'Live board updates and de-duplicated in-app and e-mail notifications.' },
  { icon: BarChart3, title: 'Delivery analytics', body: 'Project health, workload, cycle time, on-time delivery and overdue work.' },
  { icon: ShieldCheck, title: 'Audit-ready', body: 'Append-only audit trail and complete activity history for every task.' },
  { icon: Lock, title: 'Strict tenant isolation', body: 'Every organization only ever sees its own data — enforced in the API and the database.' },
  { icon: GitBranch, title: 'Safe concurrent editing', body: 'Two people editing one task never silently overwrite each other.' },
];

/** Public landing page — a Server Component (static, no client JavaScript needed). */
export default function LandingPage() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <span className="flex items-center gap-2 text-lg font-semibold">
          <span className="grid size-8 place-items-center rounded-lg bg-accent font-bold text-accent-foreground">W</span>
          WorkSphere
        </span>
        <nav aria-label="Account" className="flex items-center gap-2">
          <Link href="/login" className={buttonClasses('ghost')}>
            Sign in
          </Link>
          <Link href="/register" className={buttonClasses('primary')}>
            Get started
          </Link>
        </nav>
      </header>
      <main>
        <section className="mx-auto max-w-4xl px-6 pt-16 pb-20 text-center">
          <p className="mb-4 inline-block rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted">Project management for teams that ship</p>
          <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Plan, automate and deliver — together.</h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-muted">
            WorkSphere gives every organization its own secure workspace for projects, tasks, workflows and analytics.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/register" className={buttonClasses('primary', 'lg')}>
              Create your workspace
            </Link>
            <Link href="/login" className={buttonClasses('secondary', 'lg')}>
              Sign in
            </Link>
          </div>
        </section>
        <section aria-labelledby="features" className="mx-auto max-w-6xl px-6 pb-24">
          <h2 id="features" className="sr-only">
            Features
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {features.map(({ icon: Icon, title, body }) => (
              <li key={title} className="rounded-xl border border-border bg-surface p-5 shadow-sm">
                <Icon className="mb-3 size-5 text-accent" aria-hidden />
                <h3 className="text-sm font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-muted">{body}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className="border-t border-border py-6 text-center text-xs text-muted">WorkSphere — educational project. Synthetic data only.</footer>
    </div>
  );
}
