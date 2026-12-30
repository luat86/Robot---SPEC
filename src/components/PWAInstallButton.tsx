import React, { useEffect, useState } from 'react';
import { Download, Share, PlusSquare, Smartphone, X, ExternalLink } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { CopyLinkPlatformGroup } from './CopyLinkButton';

interface PWAInstallButtonProps {
  compact?: boolean;
  fullWidth?: boolean;
  variant?: 'solid' | 'outline';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  fullWidth = false,
  variant = 'solid',
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);

  useEffect(() => {
    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }
    const ua = navigator.userAgent.toLowerCase();
    setIsInAppBrowser(/zalo|fban|fbav|fb_iab|messenger|instagram|tiktok|micromessenger|line\//.test(ua));
  }, []);

  if (isInstalled) return null;

  const baseClass = fullWidth
    ? variant === 'outline'
      ? 'w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white text-slate-800 px-4 py-2 text-xs font-semibold hover:bg-slate-50 active:scale-[0.98] transition'
      : 'w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold hover:bg-slate-800 active:scale-[0.98] transition'
    : compact
    ? 'min-h-[36px] min-w-[36px] flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 active:scale-[0.98] transition whitespace-nowrap shrink-0'
    : variant === 'outline'
    ? 'min-h-[36px] flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 active:scale-[0.98] transition whitespace-nowrap shrink-0'
    : 'min-h-[36px] flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 active:scale-[0.98] transition whitespace-nowrap shrink-0';

  const handleClick = async () => {
    if (isInstallable && !isInIframe) {
      const ok = await install();
      if (!ok) setShowGuide(true);
    } else {
      setShowGuide(true);
    }
  };

  if (!isInstallable && !isIOS && !isAndroid) {
    return null;
  }

  return (
    <>
      <button onClick={handleClick} className={baseClass} title="Cài đặt ứng dụng lên màn hình chính">
        {isInstallable && !isInIframe ? <Download size={14} /> : <Smartphone size={14} />}
        <span>{compact ? 'Cài app' : 'Cài ứng dụng'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl border-t sm:border border-slate-200 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-4 sm:hidden" />

            <div className="flex items-start justify-between gap-3 mb-3">
              <div className="flex items-center gap-3">
                <img
                  src="/apple-touch-icon.png"
                  alt="Biểu tượng AI - SPEC"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-display leading-tight">
                    Cài AI - SPEC
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isIOS ? 'Hướng dẫn cho iPhone / iPad' : 'Hướng dẫn cho Android'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowGuide(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="Đóng"
              >
                <X size={18} />
              </button>
            </div>

            <div
              className={`mb-3 p-3 rounded-xl border text-xs space-y-2 ${
                isInIframe || isInAppBrowser
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              {(isInIframe || isInAppBrowser) && (
                <div className="flex items-start gap-2 leading-relaxed">
                  <ExternalLink size={14} className="shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    Bạn đang mở trong khung xem trước hoặc trình duyệt phụ (Zalo/Facebook). Hãy{' '}
                    <strong>sao chép đường link riêng</strong> bên dưới rồi dán mở trực tiếp bằng trình duyệt.
                  </span>
                </div>
              )}
              <CopyLinkPlatformGroup compact />
            </div>

            {isIOS ? (
              <ol className="space-y-3 text-sm text-slate-700 my-4">
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span className="leading-relaxed">
                    Mở trang này trực tiếp bằng <strong>Safari</strong>, sau đó nhấn biểu tượng{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                      Chia sẻ <Share size={14} className="text-blue-600" />
                    </span>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span className="leading-relaxed">
                    Cuộn xuống và chọn{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                      Thêm vào MH chính <PlusSquare size={14} className="text-slate-700" />
                    </span>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span className="leading-relaxed">
                    Nhấn <strong>Thêm</strong> rồi kiểm tra trang cuối màn hình chính (hoặc vuốt xuống tìm <strong>AI - SPEC</strong>).
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-slate-700 my-4">
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span className="leading-relaxed">
                    Mở trực tiếp bằng <strong>Chrome</strong> (tránh trình duyệt trong Zalo/Facebook).
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span className="leading-relaxed">
                    Nhấn nút <strong>⋮ (Menu)</strong> ở góc trên phải → chọn <strong>Cài đặt và tạo lối tắt</strong> → chọn <strong>Cài đặt</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-900 font-semibold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span className="leading-relaxed">
                    Đợi vài giây để Android tạo icon. Kiểm tra trong <strong>Ngăn kéo ứng dụng</strong> hoặc trang cuối màn hình chính với tên <strong>AI - SPEC</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[46px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.98] transition mt-2"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};
