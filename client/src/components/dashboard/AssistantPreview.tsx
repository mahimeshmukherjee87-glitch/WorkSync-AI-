import { ArrowRight, Bot, Check, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function AssistantPreview() {
  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#252357] via-[#36317d] to-[#6154bd] p-5 text-white shadow-soft sm:p-6">
      <div className="absolute -right-10 -top-16 size-48 rounded-full border border-white/10" />
      <div className="absolute -right-1 -top-8 size-28 rounded-full border border-white/10" />
      <div className="relative">
        <div className="mb-4 flex items-center justify-between">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-semibold">
            <Sparkles className="size-3 text-violet-200" /> WORKSYNC INTELLIGENCE
          </span>
          <span className="grid size-9 place-items-center rounded-xl border border-white/15 bg-white/10">
            <Bot className="size-[18px]" />
          </span>
        </div>
        <h2 className="max-w-xs text-lg font-semibold tracking-tight">
          A little clarity goes a long way.
        </h2>
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-indigo-100/80">
          Your AI teammate can help summarize progress, find blockers, and get your next plan
          started.
        </p>
        <div className="mt-5 space-y-2">
          {['What needs my attention today?', 'Summarize the Atlas project'].map((prompt) => (
            <Link
              key={prompt}
              to="/ai/assistant"
              className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.08] px-3 py-2.5 text-[11px] text-indigo-50 transition-colors hover:bg-white/[0.15]"
            >
              <span className="inline-flex items-center gap-2">
                <Check className="size-3 text-emerald-300" />
                {prompt}
              </span>
              <ArrowRight className="size-3.5" />
            </Link>
          ))}
        </div>
        <Link to="/ai/assistant">
          <Button className="mt-4 h-9 bg-white text-indigo-800 hover:bg-indigo-50">
            Open AI assistant <ArrowRight className="size-3.5" />
          </Button>
        </Link>
      </div>
    </section>
  );
}
