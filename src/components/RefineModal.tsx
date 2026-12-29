/** Streaming "refinement pass" modal used by the technique library and quick actions. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../state/store';
import { chatStream, errorMessage, isAborted } from '../lib/llm';
import { makeBlock } from '../lib/builder';
import type { ChatMessage, TargetRef } from '../lib/types';
import { formatMs } from '../lib/id';
import { Button, CopyButton, Modal } from './ui';

export interface RefineModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  messages: ChatMessage[] | null;
  target: TargetRef | null;
  onGo: (view: 'studio' | 'providers') => void;
}

export function RefineModal({ open, onClose, title, eyebrow, messages, target, onGo }: RefineModalProps) {
  const { providers, snapshotCurrent, patchDraft, addBlock, toast } = useApp();
  const [output, setOutput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ ms: number; tokens: number; model: string; stopped?: boolean } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  const provider = target ? providers.find((p) => p.id === target.providerId) : undefined;

  const run = useCallback(async () => {
    if (!messages || !target || !target.model || !provider) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setOutput('');
    setError(null);
    setMeta(null);
    setRunning(true);
    try {
      const res = await chatStream({
        provider,
        model: target.model,
        messages,
        temperature: 0.7,
        signal: controller.signal,
        onDelta: (d) => setOutput((prev) => prev + d),
      });
      setRunning(false);
      if (res.stopped) {
        setMeta({ ms: res.latencyMs, tokens: res.promptTokens + res.completionTokens, model: target.model, stopped: true });
      } else {
        if (!res.text.trim()) {
          setError('The model returned an empty response. Try again or pick another model.');
        }
        setMeta({ ms: res.latencyMs, tokens: res.promptTokens + res.completionTokens, model: target.model });
        setOutput(res.text);
      }
    } catch (err) {
      setRunning(false);
      if (isAborted(err, controller.signal)) {
        setMeta({ ms: 0, tokens: 0, model: target.model, stopped: true });
      } else {
        setError(errorMessage(err));
      }
    }
  }, [messages, target, provider]);

  // Start a new pass whenever the modal opens for a new request.
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }
    setOutput('');
    setError(null);
    setMeta(null);
    if (messages && target && target.model && provider) void run();
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, messages]);

  // Follow the stream while it is being written.
  useEffect(() => {
    const el = outputRef.current;
    if (el && running) el.scrollTop = el.scrollHeight;
  }, [output, running]);

  const canApply = Boolean(output.trim()) && !running;

  const applyReplace = () => {
    snapshotCurrent('Before AI rewrite', `Replaced by “${title}”`);
    patchDraft({ blocks: [makeBlock('custom', { label: title, content: output.trim() })] });
    toast('Draft replaced. The previous version is in History.', 'ok');
    onClose();
  };

  const applyAppend = () => {
    addBlock('custom', { label: title, content: output.trim() });
    toast('Added as a new block in the composer.', 'ok');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      eyebrow={eyebrow ?? 'Refinement pass'}
      size="lg"
      testId="refine-modal"
      footer={
        <>
          <CopyButton text={output} label="Copy" testId="refine-copy" />
          <Button icon="plus" onClick={applyAppend} disabled={!canApply} data-testid="refine-apply-append">
            Append as block
          </Button>
          <Button variant="primary" icon="check" onClick={applyReplace} disabled={!canApply} data-testid="refine-apply-replace">
            Replace draft
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-[0.78rem] text-fg-3">
          {provider && target?.model ? (
            <>
              <span className="text-fg-2">{provider.label}</span> <span className="text-fg-3">/</span>{' '}
              <span className="num text-fg-2">{target.model}</span>
            </>
          ) : (
            'No model selected'
          )}
        </div>
        <div className="flex items-center gap-2">
          {running ? (
            <Button size="sm" variant="danger" icon="stop" onClick={() => abortRef.current?.abort()} data-testid="refine-stop">
              Stop
            </Button>
          ) : (
            output && (
              <Button size="sm" icon="refresh" onClick={() => void run()} disabled={!provider || !target?.model || !messages}>
                Run again
              </Button>
            )
          )}
        </div>
      </div>

      {!provider || !target?.model ? (
        <div className="panel-inset flex flex-col items-start gap-3 p-4">
          <p className="prose-body text-[0.875rem]">
            {providers.length === 0
              ? 'Connect a provider first. Refinement passes call the model you choose.'
              : 'Pick a target model in Studio first. Refinement passes call that model.'}
          </p>
          <Button
            variant="primary"
            icon={providers.length === 0 ? 'providers' : 'studio'}
            onClick={() => {
              onClose();
              onGo(providers.length === 0 ? 'providers' : 'studio');
            }}
          >
            {providers.length === 0 ? 'Open providers' : 'Open Studio'}
          </Button>
        </div>
      ) : error ? (
        <div className="panel-inset p-4" role="alert">
          <p className="mb-1 font-medium text-accent">The refinement failed</p>
          <p className="prose-body text-[0.85rem]">{error}</p>
          <Button size="sm" icon="refresh" className="mt-3" onClick={() => void run()}>
            Retry
          </Button>
        </div>
      ) : (
        <div
          ref={outputRef}
          className={`panel-inset scroll-thin max-h-[46dvh] min-h-[140px] overflow-y-auto p-3.5 font-mono text-[0.8rem] leading-[1.65] ${running ? 'streaming is-live' : 'streaming'}`}
          data-testid="refine-output"
          aria-live="polite"
          aria-busy={running}
        >
          {output || (running ? '' : 'No output yet.')}
        </div>
      )}

      {meta && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-fg-3">
          <span>
            <span className="num text-fg-2">{meta.tokens}</span> tokens
          </span>
          {!meta.stopped && (
            <span>
              <span className="num text-fg-2">{formatMs(meta.ms)}</span> total
            </span>
          )}
          {meta.stopped && <span className="text-brass">Stopped by operator</span>}
        </div>
      )}
    </Modal>
  );
}
