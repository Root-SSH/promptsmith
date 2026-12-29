/** Shared UI primitives: buttons, fields, modal, tabs, empty states, toasts. */
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import { useCopy } from '../lib/hooks';
import { cx } from '../lib/id';
import { useApp } from '../state/store';

/* ------------------------------------------------------------------ Button */

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'secondary' | 'primary' | 'ghost' | 'danger' | 'brass';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  iconRight?: IconName;
  square?: boolean;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  iconRight,
  square,
  loading,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  const iconSize = size === 'sm' ? 14 : 16;
  return (
    <button
      type={type}
      className={cx('btn', variant !== 'secondary' && `btn-${variant}`, size !== 'md' && `btn-${size}`, square && 'btn-square', className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? (
        <Icon name="refresh" size={iconSize} className="spin" />
      ) : (
        icon && <Icon name={icon} size={iconSize} />
      )}
      {children}
      {iconRight && <Icon name={iconRight} size={iconSize} />}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  label: string;
  size?: number;
  active?: boolean;
  tone?: 'default' | 'danger';
}

export function IconButton({ icon, label, size = 17, active, tone = 'default', className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      className={cx('icon-btn', className)}
      aria-label={label}
      title={label}
      data-active={active ? 'true' : undefined}
      style={tone === 'danger' ? { color: 'var(--fg-3)' } : undefined}
      {...rest}
    >
      <Icon name={icon} size={size} />
    </button>
  );
}

/* ------------------------------------------------------------------ form fields */

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
  optional,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  optional?: boolean;
}) {
  return (
    <div className={className}>
      <label className="label flex items-baseline gap-2" htmlFor={htmlFor}>
        <span>{label}</span>
        {optional && <span className="hint font-normal">optional</span>}
      </label>
      {children}
      {error ? (
        <p className="hint mt-1.5" style={{ color: 'var(--danger)' }} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="hint mt-1.5">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx('input', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('textarea scroll-thin', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx('select', className)} {...rest}>
      {children}
    </select>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cx('relative', className)}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon name="search" size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-3" />
      <input
        id={id}
        type="search"
        className="input pl-8"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        spellCheck={false}
      />
      {value && (
        <button
          type="button"
          className="icon-btn absolute right-1 top-1/2 -translate-y-1/2"
          style={{ width: '1.9rem', height: '1.9rem' }}
          aria-label="Clear search"
          onClick={() => onChange('')}
        >
          <Icon name="x" size={14} />
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Segmented */

export interface SegOption<T extends string> {
  id: T;
  label: string;
  icon?: IconName;
  count?: number;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
  testId,
}: {
  options: SegOption<T>[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
  testId?: string;
}) {
  return (
    <div className={cx('seg overflow-x-auto no-scrollbar', className)} role="tablist" aria-label={label} data-testid={testId}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          className="seg-item"
          data-value={o.id}
          onClick={() => onChange(o.id)}
        >
          {o.icon && <Icon name={o.icon} size={14} />}
          <span>{o.label}</span>
          {typeof o.count === 'number' && <span className="seg-count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Modal */

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  footer,
  size = 'md',
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  testId?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    restoreRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = window.setTimeout(() => panelRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      restoreRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={cx('modal-panel', `modal-${size}`)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid={testId}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
            <h2 id={titleId} className="display-md break-words">
              {title}
            </h2>
          </div>
          <IconButton icon="x" label="Close dialog" onClick={onClose} data-testid="modal-close" />
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ misc */

export function CopyButton({
  text,
  label = 'Copy',
  size = 'sm',
  variant = 'secondary',
  testId,
  onCopied,
}: {
  text: string;
  label?: string;
  size?: 'sm' | 'md';
  variant?: ButtonProps['variant'];
  testId?: string;
  onCopied?: (ok: boolean) => void;
}) {
  const { copied, copy } = useCopy();
  return (
    <Button
      size={size}
      variant={variant}
      icon={copied ? 'check' : 'copy'}
      onClick={async () => {
        const ok = await copy(text);
        onCopied?.(ok);
      }}
      disabled={!text}
      data-testid={testId}
      aria-live="polite"
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}

export function EmptyState({
  icon = 'target',
  title,
  body,
  action,
  secondary,
  children,
  compact,
  testId,
}: {
  icon?: IconName;
  title: string;
  body: ReactNode;
  action?: ReactNode;
  secondary?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
  testId?: string;
}) {
  return (
    <div
      className={cx(
        'panel relative flex flex-col items-center overflow-hidden text-center',
        compact ? 'px-5 py-7' : 'px-6 py-10 sm:py-12',
      )}
      data-testid={testId}
    >
      <div className="grid-fade pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative flex w-full max-w-md flex-col items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-[5px] border border-line-strong bg-surface-2 text-accent">
          <Icon name={icon} size={20} />
        </div>
        <h3 className="display-md text-[1.35rem]">{title}</h3>
        <p className="prose-body text-[0.875rem]">{body}</p>
        {children}
        {(action || secondary) && (
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            {action}
            {secondary}
          </div>
        )}
      </div>
    </div>
  );
}

export function Skeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cx('flex flex-col gap-2', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton h-3" style={{ width: `${[100, 92, 74, 86, 60][i % 5]}%` }} />
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function SectionRule({ index, title, right }: { index: string; title: string; right?: ReactNode }) {
  return (
    <div className="section-rule">
      <span className="idx">{index}</span>
      <span className="eyebrow">{title}</span>
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
      {right}
    </div>
  );
}

/** Key/value meta row used in cards and detail lists. */
export function Meta({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[0.78rem]">
      <span className="shrink-0 text-fg-3">{label}</span>
      <span className="num min-w-0 truncate text-right text-fg-2">{children}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ toasts */

const TONE_COLOR: Record<string, string> = {
  info: 'var(--fg-2)',
  ok: 'var(--ok)',
  warn: 'var(--brass)',
  error: 'var(--accent)',
};

export function ToastHost() {
  const { toasts, dismissToast } = useApp();
  if (!toasts.length) return null;
  return createPortal(
    <div className="toast-host" role="status" aria-live="polite" data-testid="toast-host">
      {toasts.map((t) => (
        <div key={t.id} className="toast" style={{ ['--tone' as string]: TONE_COLOR[t.tone] ?? TONE_COLOR.info }}>
          <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full" style={{ background: TONE_COLOR[t.tone] ?? TONE_COLOR.info }} />
          <span className="min-w-0 flex-1 break-words">{t.message}</span>
          <button type="button" className="icon-btn -mr-1 -mt-1 h-7 w-7" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>
            <Icon name="x" size={13} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
