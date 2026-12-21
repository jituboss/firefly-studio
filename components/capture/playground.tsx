'use client';

import * as React from 'react';
import { useActionState } from 'react';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormMessage } from '@/components/auth/form-shell';
import { Receipt } from '@/components/capture/receipt';
import { NeedsAttentionNote, TraceTimeline } from '@/components/capture/trace';
import { playgroundAction, type PlaygroundState } from '@/server/ingest/actions';

const OTP_EXAMPLE = {
  label: 'One-time code (ignored)',
  text: 'Your OTP is 482913. Do not share it with anyone.',
};

export function Playground({
  sources,
  examples,
  demo = false,
}: {
  sources: { id: string; label: string }[];
  examples: { label: string; text: string }[];
  demo?: boolean;
}) {
  const [state, action, pending] = useActionState<PlaygroundState, FormData>(playgroundAction, {});
  const [text, setText] = React.useState('');
  const outcome = state.outcome;

  return (
    <div className="inner-wide:grid-cols-2 grid gap-6 lg:grid-cols-2">
      <form action={action} className="bg-card space-y-4 rounded-2xl border p-5">
        <p className="text-muted-foreground text-sm">
          Paste a message and see exactly what Capture would do with it. Nothing is booked, and
          nothing is stored.
        </p>
        <div className="space-y-1.5">
          <Label htmlFor="pg-text">Message</Label>
          <textarea
            id="pg-text"
            name="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={4000}
            required
            className="border-input bg-background focus-visible:outline-ring w-full rounded-md border p-3 font-mono text-sm shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[...examples, OTP_EXAMPLE].map((e) => (
            <button
              key={e.label}
              type="button"
              onClick={() => setText(e.text)}
              className="bg-muted hover:bg-muted/70 focus-visible:outline-ring inline-flex min-h-9 items-center rounded-full px-3.5 py-1 text-xs focus-visible:outline-2 sm:min-h-0"
            >
              {e.label}
            </button>
          ))}
        </div>
        {sources.length > 1 ? (
          <div className="space-y-1.5">
            <Label htmlFor="pg-source">Read it as source</Label>
            <Select id="pg-source" name="sourceId" defaultValue={sources[0]?.id}>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {sources.length === 1 ? (
          <input type="hidden" name="sourceId" value={sources[0]!.id} />
        ) : null}
        <label className={`flex items-center gap-2 text-sm ${demo ? 'text-muted-foreground' : ''}`}>
          <input type="checkbox" name="useModel" className="size-4" disabled={demo} /> Allow the
          model if no template fits{demo ? ' (off in the demo)' : ''}
        </label>
        <Button type="submit" disabled={pending}>
          <Play className="size-4" aria-hidden="true" />
          {pending ? 'Reading…' : 'Run'}
        </Button>
        {state.error ? <FormMessage tone="error">{state.error}</FormMessage> : null}
      </form>

      <div className="space-y-4" aria-live="polite">
        {outcome ? (
          <>
            {outcome.kind === 'candidate' ? (
              <Receipt candidate={outcome.candidate} heading="Would be booked" />
            ) : null}
            {outcome.kind === 'needs_input' ? (
              <>
                <NeedsAttentionNote>{outcome.reason}</NeedsAttentionNote>
                <Receipt candidate={outcome.partial} heading="What was understood" />
              </>
            ) : null}
            {outcome.kind === 'skip' ? (
              <NeedsAttentionNote>{`Ignored — ${outcome.reason}`}</NeedsAttentionNote>
            ) : null}
            {outcome.kind === 'failed' ? (
              <NeedsAttentionNote>{outcome.reason}</NeedsAttentionNote>
            ) : null}
            {state.modelNote ? (
              <p className="text-muted-foreground text-xs">{state.modelNote}</p>
            ) : null}
            <div className="bg-card rounded-2xl border p-5">
              <h2 className="mb-3 text-sm font-semibold">How it got there</h2>
              <TraceTimeline steps={outcome.trace} />
            </div>
          </>
        ) : (
          <div className="text-muted-foreground bg-card/50 rounded-2xl border border-dashed p-10 text-center text-sm">
            The result appears here.
          </div>
        )}
      </div>
    </div>
  );
}
