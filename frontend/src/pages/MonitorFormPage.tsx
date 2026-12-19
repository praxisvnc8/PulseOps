import { useState, type FormEvent } from 'react';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState, LoadingState } from '../components/FeedbackStates';
import { useToast } from '../components/ToastContext';
import {
  useCreateMonitorMutation,
  useMonitorDetailQuery,
  useUpdateMonitorMutation,
} from '../hooks/usePulseOps';
import { ApiClientError, getErrorMessage } from '../services/apiClient';
import type { HttpMethod, Monitor } from '../types/api';
import { cn } from '../utils/format';

const INTERVAL_PRESETS = [
  { label: '30s', value: 30 },
  { label: '1m', value: 60 },
  { label: '5m', value: 300 },
  { label: '15m', value: 900 },
];

const TIMEOUT_PRESETS = [
  { label: '5s', value: 5000 },
  { label: '10s', value: 10000 },
  { label: '30s', value: 30000 },
];

interface FormState {
  name: string;
  url: string;
  description: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  enabled: boolean;
}

const DEFAULT_FORM: FormState = {
  name: '',
  url: '',
  description: '',
  method: 'GET',
  intervalSeconds: 60,
  timeoutMs: 10000,
  expectedStatusMin: 200,
  expectedStatusMax: 299,
  enabled: true,
};

type FieldErrors = Partial<Record<keyof FormState, string>>;

function validateForm(state: FormState): FieldErrors {
  const errors: FieldErrors = {};

  if (!state.name.trim()) {
    errors.name = 'Monitor name is required';
  } else if (state.name.trim().length > 100) {
    errors.name = 'Monitor name must not exceed 100 characters';
  }

  if (!state.url.trim()) {
    errors.url = 'Endpoint URL is required';
  } else {
    try {
      const parsed = new URL(state.url.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.url = 'Only HTTP and HTTPS URLs are permitted';
      } else if (parsed.username || parsed.password) {
        errors.url = 'URLs containing embedded credentials are not permitted';
      }
    } catch {
      errors.url = 'Enter a valid absolute URL (e.g., https://api.example.com/health)';
    }
  }

  if (state.description.length > 500) {
    errors.description = 'Description must not exceed 500 characters';
  }

  if (!Number.isInteger(state.intervalSeconds) || state.intervalSeconds < 15 || state.intervalSeconds > 86400) {
    errors.intervalSeconds = 'Interval must be an integer between 15 and 86400 seconds';
  }

  if (!Number.isInteger(state.timeoutMs) || state.timeoutMs < 1000 || state.timeoutMs > 30000) {
    errors.timeoutMs = 'Timeout must be an integer between 1000 and 30000 ms';
  } else if (state.timeoutMs >= state.intervalSeconds * 1000) {
    errors.timeoutMs = 'Request timeout must be strictly shorter than the check interval';
  }

  if (!Number.isInteger(state.expectedStatusMin) || state.expectedStatusMin < 100 || state.expectedStatusMin > 599) {
    errors.expectedStatusMin = 'Status code must be between 100 and 599';
  }
  if (!Number.isInteger(state.expectedStatusMax) || state.expectedStatusMax < 100 || state.expectedStatusMax > 599) {
    errors.expectedStatusMax = 'Status code must be between 100 and 599';
  } else if (state.expectedStatusMax < state.expectedStatusMin) {
    errors.expectedStatusMax = 'Maximum status must be greater than or equal to minimum';
  }

  return errors;
}

export function MonitorFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEditing = Boolean(id);
  const detailQuery = useMonitorDetailQuery(id, '24h');

  if (isEditing && detailQuery.isLoading) {
    return <LoadingState label="Loading monitor configuration..." />;
  }

  const existing = detailQuery.data?.monitor;
  if (isEditing && (detailQuery.isError || !existing)) {
    return (
      <ErrorState
        title="Unable to load monitor"
        message={getErrorMessage(detailQuery.error)}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  return (
    <MonitorFormEditor
      key={existing?.id ?? 'new'}
      id={id}
      existing={existing}
    />
  );
}

function buildInitialForm(existing?: Monitor): FormState {
  if (!existing) {
    return DEFAULT_FORM;
  }
  return {
    name: existing.name,
    url: existing.url,
    description: existing.description,
    method: existing.method,
    intervalSeconds: existing.intervalSeconds,
    timeoutMs: existing.timeoutMs,
    expectedStatusMin: existing.expectedStatusMin,
    expectedStatusMax: existing.expectedStatusMax,
    enabled: existing.enabled,
  };
}

function MonitorFormEditor({
  id,
  existing,
}: {
  id?: string;
  existing?: Monitor;
}) {
  const isEditing = Boolean(id && existing);
  const navigate = useNavigate();
  const { notify } = useToast();

  const createMutation = useCreateMonitorMutation();
  const updateMutation = useUpdateMonitorMutation(id ?? '');

  const [form, setForm] = useState<FormState>(() => buildInitialForm(existing));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formBannerError, setFormBannerError] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
    setFormBannerError(null);
  };

  const applyServerErrors = (err: unknown) => {
    if (err instanceof ApiClientError && err.details && err.details.length > 0) {
      const nextErrors: FieldErrors = {};
      for (const detail of err.details) {
        if (detail.field && detail.field in DEFAULT_FORM) {
          nextErrors[detail.field as keyof FormState] = detail.message;
        }
      }
      if (Object.keys(nextErrors).length > 0) {
        setErrors(nextErrors);
      }
    }
    setFormBannerError(getErrorMessage(err));
  };

  const submitChanges = async (confirmReset?: boolean) => {
    setFormBannerError(null);
    const payload = {
      name: form.name.trim(),
      url: form.url.trim(),
      description: form.description.trim(),
      method: form.method,
      intervalSeconds: Number(form.intervalSeconds),
      timeoutMs: Number(form.timeoutMs),
      expectedStatusMin: Number(form.expectedStatusMin),
      expectedStatusMax: Number(form.expectedStatusMax),
      enabled: form.enabled,
    };

    try {
      if (isEditing && id) {
        const result = await updateMutation.mutateAsync({
          ...payload,
          ...(confirmReset !== undefined ? { confirmReset } : {}),
        });
        notify({
          variant: 'success',
          title: `Updated ${result.monitor.name}`,
          description: result.historyReset
            ? 'Previous history and incidents were reset for the new endpoint target.'
            : 'Configuration saved.',
        });
        navigate(`/monitors/${id}`);
      } else {
        const created = await createMutation.mutateAsync(payload);
        notify({
          variant: 'success',
          title: `Created ${created.name}`,
          description: created.enabled
            ? 'Monitor is queued for an immediate initial check.'
            : 'Monitor created in paused state.',
        });
        navigate(`/monitors/${created.id}`);
      }
    } catch (err) {
      applyServerErrors(err);
      notify({
        variant: 'error',
        title: isEditing ? 'Failed to update monitor' : 'Failed to create monitor',
        description: getErrorMessage(err),
      });
    } finally {
      setConfirmResetOpen(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateForm(form);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      setFormBannerError('Please fix the highlighted validation errors before saving.');
      return;
    }

    if (
      isEditing &&
      existing &&
      (form.url.trim() !== existing.url || form.method !== existing.method)
    ) {
      setConfirmResetOpen(true);
      return;
    }

    void submitChanges();
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <Link
          to={isEditing && id ? `/monitors/${id}` : '/monitors'}
          className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#8B949E] transition hover:text-[#E6EDF3]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isEditing ? 'Back to Monitor' : 'Back to Monitors'}
        </Link>
        <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
          {isEditing ? 'Edit Monitor' : 'Create Monitor'}
        </h1>
        <p className="mt-0.5 text-sm text-[#8B949E]">
          {isEditing
            ? 'Update probe settings, expected status range, or scheduling interval.'
            : 'Register an HTTP or HTTPS endpoint for automated availability checks.'}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-5 rounded-xl border border-[#232B36] bg-[#11161D] p-6"
      >
        {formBannerError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            {formBannerError}
          </div>
        )}

        <div>
          <label htmlFor="monitor-name" className="block text-xs font-medium text-[#E6EDF3]">
            Monitor Name <span className="text-rose-400">*</span>
          </label>
          <input
            id="monitor-name"
            type="text"
            value={form.name}
            onChange={(e) => updateField('name', e.target.value)}
            placeholder="e.g., Payments API Health"
            className={cn(
              'mt-1.5 w-full rounded-lg border bg-[#161C24] px-3 py-2 text-sm text-[#E6EDF3] placeholder-[#64748B] outline-none transition',
              errors.name
                ? 'border-rose-500/60 focus:border-rose-500'
                : 'border-[#232B36] focus:border-emerald-500/60',
            )}
          />
          {errors.name && <p className="mt-1 text-xs text-rose-400">{errors.name}</p>}
        </div>

        <div>
          <label htmlFor="monitor-url" className="block text-xs font-medium text-[#E6EDF3]">
            Endpoint URL <span className="text-rose-400">*</span>
          </label>
          <input
            id="monitor-url"
            type="url"
            value={form.url}
            onChange={(e) => updateField('url', e.target.value)}
            placeholder="https://api.example.com/health"
            className={cn(
              'mt-1.5 w-full rounded-lg border bg-[#161C24] px-3 py-2 font-mono text-sm text-[#E6EDF3] placeholder-[#64748B] outline-none transition',
              errors.url
                ? 'border-rose-500/60 focus:border-rose-500'
                : 'border-[#232B36] focus:border-emerald-500/60',
            )}
          />
          {errors.url ? (
            <p className="mt-1 text-xs text-rose-400">{errors.url}</p>
          ) : (
            <p className="mt-1 text-[11px] text-[#64748B]">
              Public HTTP/HTTPS endpoints only. Private, loopback, and metadata IPs are blocked by default.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="monitor-desc" className="block text-xs font-medium text-[#E6EDF3]">
            Description <span className="text-[#64748B]">(optional)</span>
          </label>
          <textarea
            id="monitor-desc"
            rows={2}
            value={form.description}
            onChange={(e) => updateField('description', e.target.value)}
            placeholder="What service or SLA does this endpoint represent?"
            className="mt-1.5 w-full rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-2 text-sm text-[#E6EDF3] placeholder-[#64748B] outline-none transition focus:border-emerald-500/60"
          />
          {errors.description && (
            <p className="mt-1 text-xs text-rose-400">{errors.description}</p>
          )}
        </div>

        {/* Method */}
        <div>
          <span className="block text-xs font-medium text-[#E6EDF3]">HTTP Method</span>
          <div className="mt-1.5 inline-flex rounded-lg border border-[#232B36] bg-[#0E1319] p-0.5">
            {(['GET', 'HEAD'] as const).map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => updateField('method', method)}
                className={cn(
                  'rounded-md px-4 py-1.5 font-mono text-xs font-medium transition',
                  form.method === method
                    ? 'bg-[#1F2733] text-[#E6EDF3]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]',
                )}
              >
                {method}
              </button>
            ))}
          </div>
        </div>

        {/* Interval & Timeout */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div>
            <label
              htmlFor="monitor-interval"
              className="block text-xs font-medium text-[#E6EDF3]"
            >
              Check Interval (seconds)
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {INTERVAL_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => updateField('intervalSeconds', preset.value)}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition',
                    form.intervalSeconds === preset.value
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#232B36] bg-[#161C24] text-[#8B949E] hover:text-[#E6EDF3]',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              id="monitor-interval"
              type="number"
              min={15}
              max={86400}
              value={form.intervalSeconds}
              onChange={(e) => updateField('intervalSeconds', Number(e.target.value))}
              className="mt-2 w-full rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-2 font-mono text-sm text-[#E6EDF3] outline-none focus:border-emerald-500/60"
            />
            {errors.intervalSeconds && (
              <p className="mt-1 text-xs text-rose-400">{errors.intervalSeconds}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="monitor-timeout"
              className="block text-xs font-medium text-[#E6EDF3]"
            >
              Request Timeout (ms)
            </label>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {TIMEOUT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => updateField('timeoutMs', preset.value)}
                  className={cn(
                    'rounded-md border px-2 py-1 text-[11px] font-medium transition',
                    form.timeoutMs === preset.value
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#232B36] bg-[#161C24] text-[#8B949E] hover:text-[#E6EDF3]',
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <input
              id="monitor-timeout"
              type="number"
              min={1000}
              max={30000}
              step={500}
              value={form.timeoutMs}
              onChange={(e) => updateField('timeoutMs', Number(e.target.value))}
              className="mt-2 w-full rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-2 font-mono text-sm text-[#E6EDF3] outline-none focus:border-emerald-500/60"
            />
            {errors.timeoutMs && (
              <p className="mt-1 text-xs text-rose-400">{errors.timeoutMs}</p>
            )}
          </div>
        </div>

        {/* Expected status range */}
        <div>
          <span className="block text-xs font-medium text-[#E6EDF3]">
            Expected Successful HTTP Status Range
          </span>
          <div className="mt-1.5 grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="status-min" className="block text-[11px] text-[#64748B]">
                Minimum
              </label>
              <input
                id="status-min"
                type="number"
                min={100}
                max={599}
                value={form.expectedStatusMin}
                onChange={(e) => updateField('expectedStatusMin', Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-2 font-mono text-sm text-[#E6EDF3] outline-none focus:border-emerald-500/60"
              />
              {errors.expectedStatusMin && (
                <p className="mt-1 text-xs text-rose-400">{errors.expectedStatusMin}</p>
              )}
            </div>
            <div>
              <label htmlFor="status-max" className="block text-[11px] text-[#64748B]">
                Maximum
              </label>
              <input
                id="status-max"
                type="number"
                min={100}
                max={599}
                value={form.expectedStatusMax}
                onChange={(e) => updateField('expectedStatusMax', Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-2 font-mono text-sm text-[#E6EDF3] outline-none focus:border-emerald-500/60"
              />
              {errors.expectedStatusMax && (
                <p className="mt-1 text-xs text-rose-400">{errors.expectedStatusMax}</p>
              )}
            </div>
          </div>
          <p className="mt-1 text-[11px] text-[#64748B]">
            HTTP redirects are never followed automatically. Default range is 200–299.
          </p>
        </div>

        {/* Enabled toggle */}
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-[#232B36] bg-[#0E1319] px-4 py-3">
          <div>
            <span className="block text-xs font-medium text-[#E6EDF3]">
              Enable scheduled monitoring
            </span>
            <span className="text-[11px] text-[#64748B]">
              When disabled, the monitor stays paused until resumed.
            </span>
          </div>
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(e) => updateField('enabled', e.target.checked)}
            className="h-4 w-4 accent-emerald-500"
          />
        </label>

        {/* Actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#232B36] pt-4">
          <Link
            to={isEditing && id ? `/monitors/${id}` : '/monitors'}
            className="rounded-lg border border-[#232B36] bg-[#161C24] px-4 py-2 text-xs font-medium text-[#E6EDF3] transition hover:bg-[#1C242E]"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-60"
          >
            {isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {isEditing ? 'Save Changes' : 'Create Monitor'}
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset monitoring history?"
        description="You changed the endpoint URL or HTTP method. Saving will reset this monitor's check history, uptime statistics, and incident records."
        confirmLabel="Reset & Save"
        variant="warning"
        isPending={updateMutation.isPending}
        onConfirm={() => void submitChanges(true)}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
