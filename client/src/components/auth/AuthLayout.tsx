import { Command, ShieldCheck, Sparkles, Workflow } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { ThemeToggle } from '@/components/common/ThemeToggle';

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-10 place-items-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-500 text-white shadow-lg shadow-indigo-950/15">
        <Command className="size-5" strokeWidth={2.4} aria-hidden="true" />
      </span>
      <span>
        <span className="block font-display text-[17px] font-bold tracking-tight text-foreground">
          WorkSync<span className="text-primary"> AI</span>
        </span>
        {!compact && (
          <span className="block text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            Your work, in sync
          </span>
        )}
      </span>
    </div>
  );
}

export function AuthLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground lg:grid lg:grid-cols-2">
      <aside className="relative hidden min-h-screen overflow-hidden bg-[#171831] px-12 py-10 text-white lg:flex lg:flex-col xl:px-16">
        <div className="pointer-events-none absolute -right-32 top-20 size-[27rem] rounded-full bg-violet-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-36 -left-36 size-[29rem] rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative z-10">
          <BrandMark />
        </div>
        <div className="relative z-10 my-auto max-w-xl py-16">
          <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs text-indigo-100">
            <Sparkles className="size-3.5" aria-hidden="true" /> A calmer way to move work forward
          </span>
          <h1 className="font-display text-4xl font-semibold leading-[1.13] tracking-tight xl:text-[48px]">
            Make space for your team’s best work.
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-7 text-indigo-100/75">
            Bring projects, priorities, and people into one thoughtful workspace built to keep work
            in sync.
          </p>
          <div className="mt-11 grid gap-3">
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
              <span className="grid size-10 place-items-center rounded-xl bg-violet-400/15 text-violet-200">
                <Workflow className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold">Everything in rhythm</p>
                <p className="mt-0.5 text-xs text-indigo-100/65">
                  Keep plans and progress together.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
              <span className="grid size-10 place-items-center rounded-xl bg-emerald-300/15 text-emerald-200">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold">Thoughtful by design</p>
                <p className="mt-0.5 text-xs text-indigo-100/65">
                  Private, focused, and ready for your team.
                </p>
              </div>
            </div>
          </div>
        </div>
        <p className="relative z-10 text-[11px] text-indigo-100/50">
          © {new Date().getFullYear()} WorkSync AI
        </p>
      </aside>

      <main className="relative flex min-h-screen flex-col px-5 py-5 sm:px-8 sm:py-7 lg:px-10 xl:px-16">
        <div className="flex items-center justify-between lg:justify-end">
          <div className="lg:hidden">
            <BrandMark compact />
          </div>
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center py-10 sm:py-12">
          <div className="w-full max-w-[430px]">
            <Outlet />
          </div>
        </div>
        <p className="text-center text-[11px] text-muted-foreground">
          Secure access to your WorkSync AI workspace
        </p>
      </main>
    </div>
  );
}
