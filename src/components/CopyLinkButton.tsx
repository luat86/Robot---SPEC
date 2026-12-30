import React, { useEffect, useRef, useState } from 'react';
import { Link2, Check, Smartphone, ChevronDown } from 'lucide-react';

export type CopyPlatform = 'android' | 'ios';

export async function copyAppLink(customUrl?: string): Promise<boolean> {
  const url = customUrl || window.location.origin;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fall through to legacy copy fallback
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, url.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

interface CopyLinkPlatformGroupProps {
  compact?: boolean;
  onCopied?: (platform: CopyPlatform) => void;
}

/**
 * Renders two separate one-tap copy buttons: one for Android (Chrome)
 * and one for iOS (Safari), with clear feedback telling the user where to paste.
 */
export const CopyLinkPlatformGroup: React.FC<CopyLinkPlatformGroupProps> = ({
  compact = false,
  onCopied,
}) => {
  const [copiedPlatform, setCopiedPlatform] = useState<CopyPlatform | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async (platform: CopyPlatform) => {
    const ok = await copyAppLink();
    if (!ok) return;
    setCopiedPlatform(platform);
    onCopied?.(platform);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedPlatform(null), 2500);
  };

  return (
    <div className="space-y-1.5 w-full">
      <div className={`grid grid-cols-2 ${compact ? 'gap-1.5' : 'gap-2'}`}>
        <button
          type="button"
          onClick={() => handleCopy('android')}
          className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap ${
            copiedPlatform === 'android'
              ? 'bg-emerald-600 border-emerald-600 text-white'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
          }`}
          title="Sao chép đường link để mở trên Chrome (Android)"
        >
          {copiedPlatform === 'android' ? <Check size={14} /> : <Smartphone size={14} />}
          <span>{copiedPlatform === 'android' ? 'Đã chép' : 'Android'}</span>
        </button>

        <button
          type="button"
          onClick={() => handleCopy('ios')}
          className={`min-h-[42px] px-2.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap ${
            copiedPlatform === 'ios'
              ? 'bg-slate-900 border-slate-900 text-white'
              : 'bg-slate-100 border-slate-300 text-slate-800 hover:bg-slate-200'
          }`}
          title="Sao chép đường link để mở trên Safari (iOS)"
        >
          {copiedPlatform === 'ios' ? <Check size={14} /> : <Link2 size={14} />}
          <span>{copiedPlatform === 'ios' ? 'Đã chép' : 'iOS'}</span>
        </button>
      </div>

      {copiedPlatform && (
        <p className="text-[11px] font-medium text-center text-slate-600 leading-snug">
          {copiedPlatform === 'android'
            ? 'Đã sao chép — Dán mở bằng Chrome trên Android.'
            : 'Đã sao chép — Dán mở bằng Safari trên iPhone/iPad.'}
        </p>
      )}
    </div>
  );
};

interface CopyLinkButtonProps {
  variant?: 'icon' | 'compact' | 'full';
  label?: string;
  className?: string;
  onCopied?: (platform?: CopyPlatform) => void;
}

export const CopyLinkButton: React.FC<CopyLinkButtonProps> = ({
  variant = 'compact',
  label = 'Sao chép link',
  className = '',
  onCopied,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedPlatform, setCopiedPlatform] = useState<CopyPlatform | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('touchstart', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (variant === 'full') {
    return <CopyLinkPlatformGroup onCopied={onCopied} />;
  }

  const handleCopyFor = async (platform: CopyPlatform) => {
    const ok = await copyAppLink();
    if (!ok) return;
    setCopiedPlatform(platform);
    setMenuOpen(false);
    onCopied?.(platform);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedPlatform(null), 2200);
  };

  return (
    <div ref={wrapperRef} className={`relative shrink-0 ${className}`}>
      <button
        type="button"
        onClick={() => setMenuOpen((prev) => !prev)}
        className={`min-h-[38px] min-w-[38px] sm:px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 transition-colors active:scale-[0.98] whitespace-nowrap ${
          copiedPlatform
            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
        }`}
        title={label}
        aria-label={label}
        aria-expanded={menuOpen}
      >
        {copiedPlatform ? <Check size={15} /> : <Link2 size={15} />}
        <span className="hidden md:inline">
          {copiedPlatform === 'android'
            ? 'Đã chép Android'
            : copiedPlatform === 'ios'
            ? 'Đã chép iOS'
            : 'Sao chép link'}
        </span>
        <ChevronDown size={12} className="hidden md:inline opacity-70" />
      </button>

      {menuOpen && (
        <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white border border-slate-200 shadow-xl p-1.5 z-50 space-y-1">
          <button
            type="button"
            onClick={() => handleCopyFor('android')}
            className="w-full min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-semibold text-emerald-800 hover:bg-emerald-50 flex items-center gap-2 transition-colors"
          >
            <Smartphone size={14} className="text-emerald-600 shrink-0" />
            <div>
              <div>Sao chép cho Android</div>
              <div className="text-[10px] font-normal text-slate-500">Mở dán vào Chrome</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => handleCopyFor('ios')}
            className="w-full min-h-[42px] px-3 py-2 rounded-lg text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2 transition-colors"
          >
            <Link2 size={14} className="text-slate-600 shrink-0" />
            <div>
              <div>Sao chép cho iOS</div>
              <div className="text-[10px] font-normal text-slate-500">Mở dán vào Safari</div>
            </div>
          </button>
        </div>
      )}
    </div>
  );
};
