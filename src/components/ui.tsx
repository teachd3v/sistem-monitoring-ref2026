'use client';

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
import { STATUS_LABELS } from '@/lib/format';

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

/* ---------- Tombol ---------- */

type ButtonTone = 'primary' | 'secondary' | 'danger' | 'ghost' | 'dangerGhost';

const BUTTON_TONES: Record<ButtonTone, string> = {
  primary: 'bg-emerald-700 text-white hover:bg-emerald-800 border-transparent',
  secondary: 'bg-white text-slate-800 hover:bg-slate-50 border-slate-300',
  danger: 'bg-white text-red-700 hover:bg-red-50 border-red-300',
  ghost: 'bg-transparent text-slate-700 hover:bg-slate-100 border-transparent',
  dangerGhost: 'bg-transparent text-red-700 hover:bg-red-50 border-transparent',
};

export function Button({
  tone = 'secondary',
  busy = false,
  busyLabel,
  className,
  children,
  type = 'button',
  onClick,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: ButtonTone; busy?: boolean; busyLabel?: string }) {
  return (
    <button
      type={type}
      aria-busy={busy || undefined}
      // Saat proses, klik berikutnya diabaikan tanpa membuat tombol tampak mati.
      onClick={busy ? event => event.preventDefault() : onClick}
      className={cx(
        // Tinggi minimal 44 px supaya mudah disentuh di HP.
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700',
        'disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_TONES[tone],
        className,
      )}
      {...props}
    >
      {busy && <Spinner />}
      {busy && busyLabel ? busyLabel : children}
    </button>
  );
}

export function Spinner() {
  return <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />;
}

/* ---------- Isian formulir ---------- */

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  /** Filter selalu opsional, jadi penanda "(opsional)" tidak perlu. */
  markOptional?: boolean;
}

function FieldFrame({ id, label, hint, error, required, markOptional = true, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-slate-800">
        {label}
        {required ? (
          <span className="text-red-700"> *</span>
        ) : (
          markOptional && <span className="font-normal text-slate-500"> (opsional)</span>
        )}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-slate-600">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

const CONTROL =
  'min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 shadow-xs placeholder:text-slate-500 ' +
  'focus:outline-2 focus:outline-offset-1 focus:outline-emerald-700';

function describedBy(id: string, hint: unknown, error: unknown) {
  return [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
}

export function TextField({ label, hint, error, required, markOptional, className, ...props }: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error} required={required} markOptional={markOptional}>
      <input
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cx(CONTROL, error ? 'border-red-600' : 'border-slate-300', className)}
        {...props}
      />
    </FieldFrame>
  );
}

export function TextAreaField({ label, hint, error, required, markOptional, ...props }: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error} required={required} markOptional={markOptional}>
      <textarea
        id={id}
        required={required}
        rows={3}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cx(CONTROL, error ? 'border-red-600' : 'border-slate-300')}
        {...props}
      />
    </FieldFrame>
  );
}

export function SelectField({
  label,
  hint,
  error,
  required,
  markOptional,
  options,
  placeholder,
  ...props
}: FieldProps &
  SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  const id = useId();
  return (
    <FieldFrame id={id} label={label} hint={hint} error={error} required={required} markOptional={markOptional}>
      <select
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, hint, error)}
        className={cx(CONTROL, error ? 'border-red-600' : 'border-slate-300')}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldFrame>
  );
}

/* ---------- Umpan balik ---------- */

type Tone = 'info' | 'success' | 'warning' | 'error';

const ALERT_TONES: Record<Tone, string> = {
  info: 'border-sky-300 bg-sky-50 text-sky-950',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
  warning: 'border-amber-300 bg-amber-50 text-amber-950',
  error: 'border-red-300 bg-red-50 text-red-950',
};

const ALERT_ICONS: Record<Tone, string> = { info: 'ℹ', success: '✓', warning: '!', error: '✕' };

export function Alert({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      tabIndex={tone === 'error' ? -1 : undefined}
      className={cx('flex gap-3 rounded-lg border px-4 py-3 text-sm', ALERT_TONES[tone])}
    >
      <span aria-hidden className="mt-0.5 font-bold">
        {ALERT_ICONS[tone]}
      </span>
      <div className="flex-1 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function LoadingBlock({ label = 'Memuat data…', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <div aria-busy="true" className="space-y-3">
      <span className="sr-only" role="status">
        {label}
      </span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="h-10 animate-pulse rounded-lg bg-slate-200/70" />
      ))}
    </div>
  );
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Alert
      tone="error"
      title="Data belum bisa dimuat"
      action={
        onRetry && (
          <Button tone="secondary" onClick={onRetry} className="self-start">
            Coba lagi
          </Button>
        )
      }
    >
      {message}
    </Alert>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 px-6 py-10 text-center">
      <p className="font-semibold text-slate-800">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
    </div>
  );
}

const STATUS_STYLES = {
  pending: 'bg-amber-100 text-amber-900 ring-amber-300',
  review: 'bg-sky-100 text-sky-900 ring-sky-300',
  validated: 'bg-emerald-100 text-emerald-900 ring-emerald-300',
  rejected: 'bg-red-100 text-red-900 ring-red-300',
} as const;

const STATUS_MARKS = { pending: '○', review: '?', validated: '✓', rejected: '✕' } as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS_LABELS }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1', STATUS_STYLES[status])}>
      <span aria-hidden>{STATUS_MARKS[status]}</span>
      {STATUS_LABELS[status]}
    </span>
  );
}

/* ---------- Tata letak ---------- */

export function PageHeader({
  title,
  description,
  actions,
  leading,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Mis. logo periode, di kiri judul. */
  leading?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex items-center gap-4">
        {leading}
        <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
    </div>
  );
}

export function Section({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 print:break-inside-avoid print:shadow-none">
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 id={id} className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          {description && <p className="mt-0.5 text-sm text-slate-600">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  onPage,
  label = 'data',
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (page: number) => void;
  label?: string;
}) {
  return (
    <nav aria-label={`Halaman ${label}`} className="flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-slate-700 print:hidden">
      <p>
        {total.toLocaleString('id-ID')} {label} · halaman {page} dari {totalPages}
      </p>
      <div className="flex gap-2">
        <Button onClick={() => onPage(page - 1)} disabled={page <= 1}>
          ← Sebelumnya
        </Button>
        <Button onClick={() => onPage(page + 1)} disabled={page >= totalPages}>
          Berikutnya →
        </Button>
      </div>
    </nav>
  );
}

/* ---------- Dialog ---------- */

/**
 * Dialog modal memakai <dialog> bawaan browser: fokus terkunci di dalam, Esc menutup,
 * dan fokus kembali ke tombol pembuka setelah ditutup.
 */
export function Dialog({
  open,
  title,
  description,
  onClose,
  children,
  size = 'md',
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  size?: 'md' | 'lg' | 'xl';
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      className={cx(
        'm-auto w-[calc(100%-2rem)] rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50',
        size === 'md' && 'max-w-lg',
        size === 'lg' && 'max-w-3xl',
        size === 'xl' && 'max-w-5xl',
      )}
    >
      {open && (
        <div className="flex max-h-[90dvh] flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 id={titleId} className="text-lg font-semibold">
                {title}
              </h2>
              {description && <div className="mt-0.5 text-sm text-slate-600">{description}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="-m-2 flex size-11 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-emerald-700"
            >
              <span aria-hidden className="text-xl leading-none">
                ×
              </span>
              <span className="sr-only">Tutup</span>
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}

export { cx };
