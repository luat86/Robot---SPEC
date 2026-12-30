import React, { useState } from 'react';
import { Loader2, Mail, Lock, User as UserIcon, ShieldCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { CopyLinkButton } from './CopyLinkButton';
import { PWAInstallButton } from './PWAInstallButton';

function mapFirebaseAuthError(err: any): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Bạn đã đóng cửa sổ đăng nhập Google.';
    case 'auth/popup-blocked':
      return 'Trình duyệt đã chặn cửa sổ bật lên. Vui lòng cho phép popup hoặc dùng trình duyệt Chrome/Safari.';
    case 'auth/invalid-email':
      return 'Địa chỉ email không hợp lệ.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Email hoặc mật khẩu không đúng.';
    case 'auth/email-already-in-use':
      return 'Email này đã được đăng ký. Vui lòng chuyển sang Đăng nhập.';
    case 'auth/weak-password':
      return 'Mật khẩu quá yếu (tối thiểu 6 ký tự).';
    case 'auth/operation-not-allowed':
      return 'Chế độ đăng nhập Email/Mật khẩu chưa được bật trên Firebase Console. Vui lòng dùng Google hoặc liên hệ Admin.';
    case 'auth/too-many-requests':
      return 'Bạn đã thử quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.';
    case 'auth/network-request-failed':
      return 'Không có kết nối mạng. Vui lòng kiểm tra Wi-Fi/4G.';
    default:
      return 'Đăng nhập không thành công. Vui lòng thử lại.';
  }
}

export const AuthScreen: React.FC = () => {
  const { signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword } = useAuth();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(email, password, displayName);
      }
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const trimmed = email.trim();
    if (!trimmed) {
      setNotice(null);
      setError('Vui lòng nhập email công việc phía trên trước khi bấm "Quên mật khẩu?".');
      return;
    }
    setError(null);
    setNotice(null);
    setResetLoading(true);
    try {
      await resetPassword(trimmed);
      setNotice('Đã gửi liên kết đặt lại mật khẩu tới email của bạn. Vui lòng kiểm tra hộp thư (kể cả mục Spam).');
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="h-[100dvh] overflow-y-auto scroll-touch bg-slate-200 flex flex-col items-center p-4 pt-safe pb-safe">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-xl p-6 space-y-5 my-auto">
        {/* Brand */}
        <div className="text-center space-y-2">
          <img
            src="/apple-touch-icon.png"
            alt="AI - SPEC"
            className="w-14 h-14 rounded-2xl mx-auto border border-slate-200 shadow-sm"
          />
          <div>
            <h1 className="font-display font-bold text-xl text-slate-900">AI - SPEC</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Đăng nhập để tạo và lưu trữ hồ sơ QA/QC chuẩn A4
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-snug">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 leading-snug">
            <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
            <span>{notice}</span>
          </div>
        )}

        {/* Primary Google Button */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 active:scale-[0.99] transition flex items-center justify-center gap-2.5 text-sm font-semibold text-slate-800 shadow-sm disabled:opacity-60"
        >
          {loading ? (
            <Loader2 size={17} className="animate-spin text-slate-600" />
          ) : (
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
          )}
          <span>Tiếp tục với Google</span>
        </button>

        {/* Divider */}
        <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-400">
          <div className="flex-1 h-px bg-slate-200" />
          <span>HOẶC EMAIL</span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>

        {/* Email / Password Tabs */}
        <div className="grid grid-cols-2 bg-slate-100 rounded-xl p-1">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
              setNotice(null);
            }}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
              mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
              setNotice(null);
            }}
            className={`min-h-[36px] rounded-lg text-xs font-semibold transition ${
              mode === 'signup' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Đăng ký
          </button>
        </div>

        <form onSubmit={handleEmailSubmit} className="space-y-3">
          {mode === 'signup' && (
            <div className="relative">
              <UserIcon
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Họ và tên / Tên công ty"
                maxLength={120}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200"
              />
            </div>
          )}

          <div className="relative">
            <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email công việc"
              maxLength={254}
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100"
            />
          </div>

          <div>
            <div className="relative">
              <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                minLength={mode === 'login' ? undefined : 6}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Nhập mật khẩu' : 'Mật khẩu (tối thiểu 6 ký tự)'}
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-100"
              />
            </div>

            {mode === 'login' && (
              <div className="mt-1.5 text-right">
                <button
                  type="button"
                  onClick={() => void handleForgotPassword()}
                  disabled={loading || resetLoading}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline disabled:opacity-50"
                >
                  {resetLoading ? 'Đang gửi...' : 'Quên mật khẩu?'}
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || resetLoading}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading && <Loader2 size={16} className="animate-spin" />}
            {mode === 'login' ? 'Đăng nhập bằng Email' : 'Tạo tài khoản mới'}
          </button>
        </form>

        {mode === 'signup' && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-snug">
            <ShieldCheck size={15} className="text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Tài khoản mới cần được quản trị viên duyệt và cấp hạn mức trước khi sử dụng.
            </span>
          </div>
        )}

        {/* Secondary outline install CTA + clearly separated copy-link section */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <PWAInstallButton fullWidth variant="outline" />
          <div className="pt-4 border-t border-slate-100">
            <p className="text-[11px] font-medium text-slate-500 text-center mb-2.5">
              Sao chép đường link mở trên:
            </p>
            <CopyLinkButton variant="full" />
          </div>
        </div>
      </div>
    </div>
  );
};
