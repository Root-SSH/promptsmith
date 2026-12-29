/** Providers: add, edit, test and remove OpenAI-compatible endpoints. */
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../state/store';
import type { ConnectionTest, HeaderPair, Provider } from '../lib/types';
import { errorMessage, fetchModels, normalizeBaseUrl, testConnection, validateBaseUrl } from '../lib/llm';
import { cx, uid } from '../lib/id';
import { Icon } from '../components/Icon';
import { Button, EmptyState, Field, IconButton, Input, Modal } from '../components/ui';
import type { ViewProps } from '../App';
import { ViewHeader } from './ViewHeader';

const PRESETS: Array<{ label: string; baseUrl: string; hint: string }> = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', hint: 'Platform key' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', hint: 'One key, many models' },
  { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', hint: 'Fast open models' },
  { label: 'Together', baseUrl: 'https://api.together.xyz/v1', hint: 'Open-weight models' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', hint: 'DeepSeek models' },
  { label: 'Ollama', baseUrl: 'http://localhost:11434/v1', hint: 'Local, no key needed' },
  { label: 'LM Studio', baseUrl: 'http://localhost:1234/v1', hint: 'Local, no key needed' },
];

interface FormState {
  id: string | null;
  label: string;
  baseUrl: string;
  apiKey: string;
  headers: HeaderPair[];
  enabled: boolean;
}

const EMPTY_FORM: FormState = { id: null, label: '', baseUrl: '', apiKey: '', headers: [], enabled: true };

function toForm(p: Provider): FormState {
  return { id: p.id, label: p.label, baseUrl: p.baseUrl, apiKey: p.apiKey, headers: p.headers.map((h) => ({ ...h })), enabled: p.enabled };
}

export function ProvidersView({ onGo }: ViewProps) {
  const app = useApp();
  const { providers, session, deleteProvider, setProviderEnabled, setModels, toast } = app;
  const se = session;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [results, setResults] = useState<Record<string, ConnectionTest>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  const openAdd = () => {
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (p: Provider) => {
    setForm(toForm(p));
    setDialogOpen(true);
  };

  const runTest = async (p: Provider) => {
    setTestingId(p.id);
    const res = await testConnection(p);
    setResults((r) => ({ ...r, [p.id]: res }));
    if (res.ok && res.models) setModels(p.id, res.models);
    setTestingId(null);
    toast(res.ok ? `${p.label}: ${res.message}` : `${p.label}: ${res.message}`, res.ok ? 'ok' : 'error');
  };

  const refresh = useCallback(
    async (p: Provider, silent = false) => {
      setRefreshingId(p.id);
      try {
        const { models } = await fetchModels(p);
        setModels(p.id, models);
        if (!silent) toast(`Loaded ${models.length} model${models.length === 1 ? '' : 's'} from ${p.label}.`, 'ok');
      } catch (err) {
        if (!silent) toast(errorMessage(err), 'error');
      } finally {
        setRefreshingId((cur) => (cur === p.id ? null : cur));
      }
    },
    [setModels, toast],
  );

  // Refresh the model list of enabled providers once when this view opens without a cache.
  useEffect(() => {
    for (const p of providers) {
      if (p.enabled && !se.models[p.id]) void refresh(p, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaved = (saved: Provider) => {
    setDialogOpen(false);
    toast(`Provider “${saved.label}” saved. Keys stay in this browser.`, 'ok');
    if (saved.enabled) void refresh(saved, true);
  };

  return (
    <div>
      <ViewHeader
        id="providers"
        actions={
          <Button variant="primary" icon="plus" onClick={openAdd} data-testid="provider-add">
            Add provider
          </Button>
        }
      />

      <div className="panel mb-5 flex items-start gap-3 p-4">
        <span className="flex h-9 w-9 flex-none items-center justify-center rounded-[4px] border border-line bg-surface-2 text-accent">
          <Icon name="lock" size={17} />
        </span>
        <div className="min-w-0">
          <h2 className="text-[0.9rem] font-medium">Keys stay in this browser</h2>
          <p className="prose-body mt-1 text-[0.83rem]">
            API keys are saved in this browser&apos;s <span className="num">localStorage</span> and sent only to the provider you configure, per request. Requests go
            through the app&apos;s own <span className="num">/api/proxy</span> to avoid CORS, with a direct call as fallback. JSON exports never include keys.
          </p>
        </div>
      </div>

      {providers.length === 0 ? (
        <EmptyState
          icon="providers"
          title="Connect your first provider"
          body="PROMPTSMITH talks to any OpenAI-compatible endpoint: OpenAI, OpenRouter, Groq, Together, DeepSeek, Ollama, LM Studio or your own gateway. You need a base URL and an API key. Local runtimes can leave the key empty."
          action={
            <Button variant="primary" icon="plus" onClick={openAdd} data-testid="provider-add-empty">
              Add provider
            </Button>
          }
          testId="provider-empty"
        />
      ) : (
        <div className="stagger flex flex-col gap-3" data-testid="provider-list">
          {providers.map((p, i) => {
            const res = results[p.id];
            const models = session.models[p.id];
            const keyShown = reveal[p.id];
            return (
              <article key={p.id} className="panel p-4 sm:p-5" data-testid="provider-card" data-id={p.id} data-label={p.label} style={{ ['--i' as string]: Math.min(i, 8) }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="display-md break-all text-[1.4rem]">{p.label}</h2>
                      <span className={cx('chip', p.enabled ? 'chip-ok' : '')}>{p.enabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                    <div className="num mt-1 break-all text-[0.8rem] text-fg-2" data-testid="provider-baseurl">
                      {p.baseUrl}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="mr-1 flex cursor-pointer items-center gap-2 text-[0.78rem] text-fg-2">
                      <input
                        type="checkbox"
                        className="check"
                        checked={p.enabled}
                        onChange={(e) => {
                          setProviderEnabled(p.id, e.target.checked);
                          toast(e.target.checked ? `${p.label} enabled.` : `${p.label} disabled.`, 'info');
                        }}
                        data-testid="provider-enabled"
                      />
                      Enabled
                    </label>
                    <Button size="sm" icon="play" loading={testingId === p.id} onClick={() => void runTest(p)} data-testid="provider-test">
                      {testingId === p.id ? 'Testing…' : 'Test connection'}
                    </Button>
                    <Button size="sm" icon="studio" onClick={() => openEdit(p)} data-testid="provider-edit">
                      Edit
                    </Button>
                    <IconButton
                      icon="trash"
                      label={`Delete ${p.label}`}
                      onClick={() => {
                        deleteProvider(p.id);
                        setResults((r) => {
                          const next = { ...r };
                          delete next[p.id];
                          return next;
                        });
                        toast(`Provider “${p.label}” deleted, including its key.`, 'info');
                      }}
                      data-testid="provider-delete"
                    />
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.76rem] text-fg-3">
                  <span className="flex items-center gap-1.5">
                    <Icon name="key" size={13} />
                    API key:
                    {p.apiKey ? (
                      <>
                        <span className="num text-fg-2" data-testid="provider-key">
                          {keyShown ? p.apiKey : `••••••••${p.apiKey.slice(-4)}`}
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: '1.7rem', height: '1.7rem' }}
                          aria-label={keyShown ? 'Hide API key' : 'Reveal API key'}
                          onClick={() => setReveal((r) => ({ ...r, [p.id]: !r[p.id] }))}
                          data-testid="provider-key-toggle"
                        >
                          <Icon name={keyShown ? 'eyeOff' : 'eye'} size={14} />
                        </button>
                      </>
                    ) : (
                      <span>none</span>
                    )}
                  </span>
                  <span>
                    Extra headers: <span className="num text-fg-2">{p.headers.filter((h) => h.key.trim()).length}</span>
                  </span>
                  <span>
                    Models cached: <span className="num text-fg-2" data-testid="provider-model-count">{models?.length ?? 0}</span>
                  </span>
                  <button type="button" className="skin-link ml-auto inline-flex items-center gap-1.5 text-[0.76rem]" onClick={() => void refresh(p)} disabled={refreshingId === p.id} data-testid="provider-refresh">
                    <Icon name="refresh" size={13} className={refreshingId === p.id ? 'spin' : undefined} />
                    {refreshingId === p.id ? 'Loading models…' : 'Fetch models'}
                  </button>
                </div>

                {res && (
                  <div
                    className="anim-rise mt-3 flex items-start gap-2.5 rounded-[4px] border px-3 py-2.5 text-[0.82rem]"
                    style={{ borderColor: res.ok ? 'color-mix(in srgb, var(--ok) 45%, transparent)' : 'color-mix(in srgb, var(--accent) 50%, transparent)', background: res.ok ? 'var(--ok-soft)' : 'var(--accent-soft)' }}
                    role="status"
                    data-testid="provider-test-result"
                    data-ok={res.ok}
                  >
                    <Icon name={res.ok ? 'check' : 'alert'} size={16} className="mt-0.5 flex-none" style={{ color: res.ok ? 'var(--ok)' : 'var(--accent)' }} />
                    <div className="min-w-0">
                      <p className="break-words" style={{ color: 'var(--fg)' }} data-testid="provider-test-message">
                        {res.message}
                      </p>
                      <p className="mt-0.5 text-[0.73rem] text-fg-3">Checked just now · via {res.via}</p>
                    </div>
                  </div>
                )}

                {models && models.length > 0 && (
                  <div className="mt-3">
                    <div className="eyebrow mb-1.5 text-[0.58rem]">Available models</div>
                    <div className="scroll-thin flex max-h-28 flex-wrap gap-1.5 overflow-y-auto" data-testid="provider-models">
                      {models.map((m) => (
                        <span key={m.id} className="chip">
                          {m.id}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <ProviderDialog
        open={dialogOpen}
        form={form}
        setForm={setForm}
        onClose={() => setDialogOpen(false)}
        onSaved={handleSaved}
      />

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.76rem] text-fg-3">
        <button type="button" className="skin-link" onClick={() => onGo('studio')}>
          Back to Studio
        </button>
        <span>Keys are never logged, synced or exported.</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ dialog */

function ProviderDialog({
  open,
  form,
  setForm,
  onClose,
  onSaved,
}: {
  open: boolean;
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  onClose: () => void;
  onSaved: (p: Provider) => void;
}) {
  const { saveProvider, toast } = useApp();
  const [errors, setErrors] = useState<{ label?: string; baseUrl?: string }>({});
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<ConnectionTest | null>(null);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (open) {
      setErrors({});
      setTest(null);
      setTesting(false);
      setShowKey(false);
    }
  }, [open]);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const draftProvider = (): Provider => ({
    id: form.id ?? uid('prov-'),
    label: form.label.trim() || 'New provider',
    baseUrl: normalizeBaseUrl(form.baseUrl),
    apiKey: form.apiKey.trim(),
    headers: form.headers.filter((h) => h.key.trim()).map((h) => ({ key: h.key.trim(), value: h.value })),
    enabled: form.enabled,
    createdAt: Date.now(),
  });

  const validate = (): boolean => {
    const next: { label?: string; baseUrl?: string } = {};
    if (!form.label.trim()) next.label = 'Give this provider a short label, for example “OpenAI” or “Lab gateway”.';
    const urlError = validateBaseUrl(form.baseUrl);
    if (urlError) next.baseUrl = urlError;
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleTest = async () => {
    if (!validate()) return;
    setTesting(true);
    setTest(null);
    const res = await testConnection(draftProvider());
    setTest(res);
    setTesting(false);
  };

  const handleSave = () => {
    if (!validate()) return;
    const saved = draftProvider();
    saveProvider(saved);
    onSaved(saved);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={form.id ? 'Edit provider' : 'Add provider'}
      eyebrow="OpenAI-compatible endpoint"
      size="lg"
      testId="provider-dialog"
      footer={
        <>
          <Button icon="play" loading={testing} onClick={() => void handleTest()} data-testid="provider-dialog-test">
            {testing ? 'Testing…' : 'Test connection'}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" onClick={handleSave} data-testid="provider-save">
            {form.id ? 'Save changes' : 'Save provider'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!form.id && (
          <div>
            <span className="label">Quick fill</span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={cx('chip', form.baseUrl === preset.baseUrl && 'chip-accent')}
                  title={`${preset.baseUrl} · ${preset.hint}`}
                  onClick={() => set({ label: form.label.trim() || preset.label, baseUrl: preset.baseUrl })}
                  data-testid={`provider-preset-${preset.label.toLowerCase().replace(/\s+/g, '-')}`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="hint mt-2">Fills the label and base URL. You still add your own key.</p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Label" htmlFor="provider-label" error={errors.label}>
            <Input
              id="provider-label"
              value={form.label}
              onChange={(e) => set({ label: e.target.value })}
              placeholder="e.g. OpenAI production"
              maxLength={60}
              aria-invalid={Boolean(errors.label)}
              data-testid="provider-label"
            />
          </Field>
          <Field label="Base URL" htmlFor="provider-baseurl" error={errors.baseUrl} hint="Usually ends in /v1. Trailing slashes and /chat/completions are removed.">
            <Input
              id="provider-baseurl"
              value={form.baseUrl}
              onChange={(e) => set({ baseUrl: e.target.value })}
              placeholder="https://api.openai.com/v1"
              spellCheck={false}
              autoComplete="off"
              className="font-mono text-[0.8rem]"
              aria-invalid={Boolean(errors.baseUrl)}
              data-testid="provider-baseurl"
            />
          </Field>
        </div>

        <Field label="API key" htmlFor="provider-apikey" hint="Stored only in this browser. Leave empty for local runtimes such as Ollama or LM Studio that do not check a key.">
          <div className="flex items-center gap-1.5">
            <Input
              id="provider-apikey"
              type={showKey ? 'text' : 'password'}
              value={form.apiKey}
              onChange={(e) => set({ apiKey: e.target.value })}
              placeholder="sk-…"
              spellCheck={false}
              autoComplete="off"
              className="font-mono text-[0.8rem]"
              data-testid="provider-apikey"
            />
            <IconButton icon={showKey ? 'eyeOff' : 'eye'} label={showKey ? 'Hide API key' : 'Reveal API key'} onClick={() => setShowKey((s) => !s)} data-testid="provider-apikey-toggle" />
          </div>
        </Field>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="label mb-0">Extra headers</span>
            <Button size="sm" variant="ghost" icon="plus" onClick={() => set({ headers: [...form.headers, { key: '', value: '' }] })} data-testid="provider-header-add">
              Add header
            </Button>
          </div>
          {form.headers.length === 0 ? (
            <p className="hint">Optional. Some gateways need headers such as <span className="num">HTTP-Referer</span> or <span className="num">X-Tenant</span>. The API key is sent as <span className="num">Authorization: Bearer …</span> unless you define your own Authorization header.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {form.headers.map((h, i) => (
                <div key={i} className="flex items-center gap-2" data-testid="provider-header-row">
                  <Input
                    aria-label={`Header ${i + 1} name`}
                    value={h.key}
                    onChange={(e) => set({ headers: form.headers.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })}
                    placeholder="Header name"
                    className="font-mono text-[0.78rem] sm:w-52"
                    data-testid="provider-header-key"
                  />
                  <Input
                    aria-label={`Header ${i + 1} value`}
                    value={h.value}
                    onChange={(e) => set({ headers: form.headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })}
                    placeholder="Value"
                    className="min-w-0 flex-1 font-mono text-[0.78rem]"
                    data-testid="provider-header-value"
                  />
                  <IconButton icon="trash" label={`Remove header ${i + 1}`} onClick={() => set({ headers: form.headers.filter((_, j) => j !== i) })} data-testid="provider-header-remove" />
                </div>
              ))}
            </div>
          )}
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-[0.84rem]">
          <input type="checkbox" className="check" checked={form.enabled} onChange={(e) => set({ enabled: e.target.checked })} data-testid="provider-form-enabled" />
          <span>Enabled — show this provider in model pickers and route requests to it</span>
        </label>

        {test && (
          <div
            className="anim-rise flex items-start gap-2.5 rounded-[4px] border px-3 py-2.5 text-[0.82rem]"
            style={{ borderColor: test.ok ? 'color-mix(in srgb, var(--ok) 45%, transparent)' : 'color-mix(in srgb, var(--accent) 50%, transparent)', background: test.ok ? 'var(--ok-soft)' : 'var(--accent-soft)' }}
            role="status"
            data-testid="provider-dialog-test-result"
            data-ok={test.ok}
          >
            <Icon name={test.ok ? 'check' : 'alert'} size={16} className="mt-0.5 flex-none" style={{ color: test.ok ? 'var(--ok)' : 'var(--accent)' }} />
            <div className="min-w-0">
              <p className="break-words" style={{ color: 'var(--fg)' }}>
                {test.message}
              </p>
              {test.ok && <p className="mt-0.5 text-[0.73rem] text-fg-3">Save the provider to cache this model list.</p>}
            </div>
          </div>
        )}

        <p className="hint flex items-start gap-1.5">
          <Icon name="info" size={13} className="mt-0.5 flex-none" />
          <span>
            <button
              type="button"
              className="skin-link"
              onClick={() => {
                if (!validate()) return;
                void (async () => {
                  const res = await testConnection(draftProvider());
                  setTest(res);
                  toast(res.ok ? 'Connection works. Save the provider to keep it.' : res.message, res.ok ? 'ok' : 'error');
                })();
              }}
            >
              Test
            </button>{' '}
            calls <span className="num">GET /models</span> through the app proxy (or directly if the proxy is not deployed). Nothing is stored on any server.
          </span>
        </p>
      </div>
    </Modal>
  );
}

