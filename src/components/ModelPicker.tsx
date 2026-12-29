/** Provider + model pickers shared by Studio, Assist, Bench and Chains. */
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../state/store';
import { errorMessage, fetchModels } from '../lib/llm';
import type { ModelInfo, TargetRef, ViewId } from '../lib/types';
import { Icon } from './Icon';
import { Button, EmptyState, IconButton, Select } from './ui';

/** Cached model lists plus a refresh helper that talks to the provider. */
export function useModels() {
  const { providers, session, setModels, toast } = useApp();
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const refresh = useCallback(
    async (providerId: string, silent = false): Promise<ModelInfo[]> => {
      const provider = providers.find((p) => p.id === providerId);
      if (!provider) return [];
      setLoadingId(providerId);
      try {
        const { models } = await fetchModels(provider);
        setModels(providerId, models);
        if (!silent) toast(`Loaded ${models.length} model${models.length === 1 ? '' : 's'} from ${provider.label}.`, 'ok');
        return models;
      } catch (err) {
        if (!silent) toast(errorMessage(err), 'error');
        return [];
      } finally {
        setLoadingId((cur) => (cur === providerId ? null : cur));
      }
    },
    [providers, setModels, toast],
  );

  return { modelsByProvider: session.models, refresh, loadingId };
}

export interface ModelPickerProps {
  target: TargetRef | null;
  onChange: (target: TargetRef) => void;
  idPrefix: string;
  testIdPrefix?: string;
  autoSelectModel?: boolean;
}

export function ModelPicker({ target, onChange, idPrefix, testIdPrefix = idPrefix, autoSelectModel = true }: ModelPickerProps) {
  const { providers } = useApp();
  const { modelsByProvider, refresh, loadingId } = useModels();
  const [custom, setCustom] = useState(false);
  const providerId = target?.providerId ?? '';
  const model = target?.model ?? '';
  const models = providerId ? modelsByProvider[providerId] : undefined;
  const provider = providers.find((p) => p.id === providerId);
  const loading = loadingId === providerId && Boolean(providerId);

  // With no provider chosen yet, default to the first enabled one.
  useEffect(() => {
    if (providerId) return;
    const first = providers.find((p) => p.enabled);
    if (first) onChange({ providerId: first.id, model: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, providers]);

  // Fetch the model list once per provider selection when it is not cached.
  useEffect(() => {
    if (!providerId || !provider) return;
    if (modelsByProvider[providerId]) return;
    void refresh(providerId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId]);

  // Default to the first available model when the model is still empty.
  useEffect(() => {
    if (!autoSelectModel || !providerId || model || !models || models.length === 0) return;
    onChange({ providerId, model: models[0].id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [providerId, model, models]);

  const options = providers.filter((p) => p.enabled || p.id === providerId);
  const inList = Boolean(models?.some((m) => m.id === model));
  const showSelect = Boolean(models && models.length > 0) && !custom;
  const selectValue = showSelect ? (inList ? model : model ? '__custom__' : '') : '';

  return (
    <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
      <div className="min-w-0 sm:w-[42%]">
        <label htmlFor={`${idPrefix}-provider`} className="sr-only">
          Provider
        </label>
        <Select
          id={`${idPrefix}-provider`}
          data-testid={`${testIdPrefix}-provider`}
          value={providerId}
          onChange={(e) => {
            setCustom(false);
            onChange({ providerId: e.target.value, model: '' });
          }}
        >
          <option value="">Select provider…</option>
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
              {p.enabled ? '' : ' (disabled)'}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        {showSelect ? (
          <>
            <label htmlFor={`${idPrefix}-model`} className="sr-only">
              Model
            </label>
            <Select
              id={`${idPrefix}-model`}
              data-testid={`${testIdPrefix}-model`}
              value={selectValue}
              onChange={(e) => {
                if (e.target.value === '__custom__') {
                  setCustom(true);
                  onChange({ providerId, model: '' });
                } else {
                  onChange({ providerId, model: e.target.value });
                }
              }}
              className="min-w-0 flex-1"
            >
              <option value="">{loading ? 'Loading models…' : 'Select model…'}</option>
              {models?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
              <option value="__custom__">Custom model…</option>
            </Select>
          </>
        ) : (
          <>
            <label htmlFor={`${idPrefix}-model-input`} className="sr-only">
              Model id
            </label>
            <input
              id={`${idPrefix}-model-input`}
              data-testid={`${testIdPrefix}-model-input`}
              className="input min-w-0 flex-1 font-mono text-[0.8rem]"
              placeholder={providerId ? 'model id, e.g. gpt-4o-mini' : 'Choose a provider first'}
              value={model}
              disabled={!providerId}
              onChange={(e) => onChange({ providerId, model: e.target.value })}
              autoComplete="off"
              spellCheck={false}
            />
            {custom && models && models.length > 0 && (
              <IconButton
                icon="list"
                label="Pick from model list"
                onClick={() => {
                  setCustom(false);
                  onChange({ providerId, model: '' });
                }}
                data-testid={`${testIdPrefix}-model-list`}
              />
            )}
          </>
        )}
        <IconButton
          icon="refresh"
          label={loading ? 'Loading models…' : `Refresh models${provider ? ` from ${provider.label}` : ''}`}
          disabled={!providerId || loading}
          onClick={() => void refresh(providerId)}
          data-testid={`${testIdPrefix}-models-refresh`}
        >
          <Icon name="refresh" size={16} className={loading ? 'spin' : undefined} />
        </IconButton>
      </div>
    </div>
  );
}

/** One to three model slots with add/remove. */
export function TargetsEditor({
  targets,
  onChange,
  max = 3,
  idPrefix,
  addLabel = 'Add target',
  emptyHint,
}: {
  targets: TargetRef[];
  onChange: (next: TargetRef[]) => void;
  max?: number;
  idPrefix: string;
  addLabel?: string;
  emptyHint?: string;
}) {
  const { providers } = useApp();

  // Start with one slot pointing at the first enabled provider.
  useEffect(() => {
    if (targets.length > 0) return;
    const first = providers.find((p) => p.enabled) ?? providers[0];
    if (first) onChange([{ providerId: first.id, model: '' }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targets.length, providers]);

  if (providers.length === 0) {
    return <p className="hint">{emptyHint ?? 'Connect a provider to choose models.'}</p>;
  }

  return (
    <div className="flex flex-col gap-2">
      {targets.map((t, i) => (
        <div key={i} className="flex items-center gap-2" data-testid={`${idPrefix}-row-${i}`}>
          <span className="num hidden w-5 flex-none text-[0.7rem] text-fg-3 sm:block">{String.fromCharCode(65 + i)}</span>
          <div className="min-w-0 flex-1">
            <ModelPicker
              idPrefix={`${idPrefix}-${i}`}
              testIdPrefix={`${idPrefix}-${i}`}
              target={t}
              onChange={(next) => onChange(targets.map((x, j) => (j === i ? next : x)))}
            />
          </div>
          <IconButton
            icon="x"
            label="Remove target"
            disabled={targets.length <= 1}
            onClick={() => onChange(targets.filter((_, j) => j !== i))}
            data-testid={`${idPrefix}-${i}-remove`}
          />
        </div>
      ))}
      {targets.length < max && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            icon="plus"
            onClick={() => onChange([...targets, { providerId: '', model: '' }])}
            data-testid={`${idPrefix}-add`}
          >
            {addLabel}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Shown wherever a feature needs a provider and none is connected. */
export function ProviderGate({
  what,
  onGo,
}: {
  what: string;
  onGo: (view: ViewId) => void;
}) {
  const { providers } = useApp();
  if (providers.some((p) => p.enabled)) return null;
  return (
    <EmptyState
      icon="providers"
      title="Connect a model provider"
      body={
        <>
          {what} needs an OpenAI-compatible endpoint. Add a base URL and an API key. The key stays in this browser
          (<span className="num">localStorage</span>) and is never sent anywhere else.
        </>
      }
      action={
        <Button variant="primary" icon="providers" onClick={() => onGo('providers')} data-testid="gate-open-providers">
          Open providers
        </Button>
      }
      compact
      testId="provider-gate"
    />
  );
}

/** Resolve a target, falling back to the first configured/default target. */
export function useDefaultTarget(): TargetRef | null {
  const { settings, providers, session } = useApp();
  const valid = (t: TargetRef | undefined | null): t is TargetRef =>
    Boolean(t && t.providerId && providers.some((p) => p.id === t.providerId && p.enabled));
  if (valid(settings.studioTargets[0])) {
    const t = settings.studioTargets[0];
    if (t.model) return t;
    const m = session.models[t.providerId]?.[0]?.id;
    if (m) return { providerId: t.providerId, model: m };
  }
  if (valid(settings.benchTargets[0]) && settings.benchTargets[0].model) return settings.benchTargets[0];
  const first = providers.find((p) => p.enabled);
  if (!first) return null;
  const model = session.models[first.id]?.[0]?.id ?? '';
  return { providerId: first.id, model };
}
