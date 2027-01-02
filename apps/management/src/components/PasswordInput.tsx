import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes } from 'react';
import { useI18n } from '../i18n/LanguageContext';

export function PasswordInput({
  className = '',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative w-full">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        className={`w-full ${className} pr-11`}
      />
      <button
        type="button"
        onClick={() => setVisible(v => !v)}
        aria-label={t(visible ? 'common.hideSecret' : 'common.showSecret')}
        aria-pressed={visible}
        className="absolute right-0.5 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-text-muted transition-colors hover:bg-tint hover:text-brand-primary"
      >
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}
