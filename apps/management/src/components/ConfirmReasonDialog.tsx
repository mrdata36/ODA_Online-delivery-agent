import { AlertTriangle, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useDialogFocusTrap } from '../hooks/useDialogFocusTrap';
import { useI18n } from '../i18n/LanguageContext';

export function ConfirmReasonDialog({
  title,
  description,
  confirmLabel,
  reasonLabel,
  reasonPlaceholder,
  reasonRequired = true,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonRequired?: boolean;
  busy?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();
  const dialogRef = useDialogFocusTrap<HTMLDivElement>(true, onClose, !busy);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (reasonRequired && trimmed.length < 3) {
      setError(t('common.reasonRequired'));
      return;
    }
    setError('');
    void onConfirm(trimmed);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-text/50 p-0 md:items-center md:p-4"
      onClick={() => { if (!busy) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onClick={event => event.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border border-border bg-surface p-5 shadow-card md:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-error/10 text-error">
              <AlertTriangle size={18} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="font-display text-base font-extrabold text-text">{title}</h2>
              <p id={descId} className="mt-1 text-xs leading-relaxed text-text-muted">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('common.closeDialog')}
            className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-app-bg text-text hover:bg-tint disabled:opacity-40"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
          <label className="block space-y-1 text-xs font-semibold text-text-secondary">
            <span>
              {reasonLabel ?? t('common.reason')} {!reasonRequired && <span className="font-normal text-text-muted">{t('common.optional')}</span>}
            </span>
            <textarea
              autoFocus
              rows={3}
              maxLength={240}
              disabled={busy}
              value={reason}
              onChange={event => {
                if (error) setError('');
                setReason(event.target.value);
              }}
              placeholder={reasonPlaceholder ?? t('common.reasonPlaceholder')}
              className="w-full rounded-xl border border-border bg-app-bg p-3 text-sm text-text placeholder:text-text-muted focus:border-brand-primary focus:outline-none"
            />
          </label>
          {error && (
            <p role="alert" aria-live="assertive" className="rounded-xl border border-error/30 bg-error/10 px-3 py-2 text-xs font-semibold text-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="min-h-11 rounded-full border border-border bg-surface px-4 text-xs font-bold text-text-secondary hover:bg-tint disabled:opacity-40"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 rounded-full bg-error px-5 text-xs font-bold text-surface hover:bg-error/90 disabled:opacity-50"
            >
              {busy ? t('common.processing') : (confirmLabel ?? t('common.confirm'))}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
