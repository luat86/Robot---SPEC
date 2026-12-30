import React, { useState } from 'react';
import {
  Clock,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

export const AccountStatusScreen: React.FC = () => {
  const {
    user,
    profile,
    profileError,
    resendVerificationEmail,
    refreshUserVerification,
    refreshProfile,
    signOut,
  } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleAction = async (fn: () => Promise<void>, successText?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      if (successText) setNotice(successText);
    } catch {
      setNotice('Không thể thực hiện lúc này. Vui lòng thử lại sau ít phút.');
    } finally {
      setBusy(false);
    }
  };

  let icon = <Clock size={26} className="text-amber-600" />;
  let iconBg = 'bg-amber-50';
  let title = 'Đang chờ Admin duyệt tài khoản';
  let desc =
    'Tài khoản của bạn đã đăng ký thành công. Vui lòng liên hệ quản trị viên để được kích hoạt và cấp hạn mức sử dụng.';
  let mode: 'unverified' | 'error' | 'pending' | 'locked' = 'pending';

  if (profileError) {
    mode = 'error';
    icon = <AlertTriangle size={26} className="text-red-600" />;
    iconBg = 'bg-red-50';
    title = 'Không thể tải tài khoản';
    desc = profileError;
  } else if (user && !user.emailVerified) {
    mode = 'unverified';
    icon = <MailCheck size={26} className="text-indigo-600" />;
    iconBg = 'bg-indigo-50';
    title = 'Vui lòng xác minh email';
    desc = `Chúng tôi đã gửi liên kết xác minh tới ${user.email || 'email của bạn'}. Hãy mở hộp thư (kể cả Spam), bấm xác nhận rồi quay lại nhấn "Tôi đã xác minh".`;
  } else if (profile?.status === 'locked') {
    mode = 'locked';
    icon = <Lock size={26} className="text-red-600" />;
    iconBg = 'bg-red-50';
    title = 'Tài khoản đã bị khóa';
    desc =
      profile.note ||
      'Tài khoản của bạn tạm thời bị khóa bởi quản trị viên. Vui lòng liên hệ hỗ trợ để được mở lại.';
  }

  return (
    <div className="h-[100dvh] overflow-y-auto scroll-touch bg-slate-200 flex flex-col items-center p-4 pt-safe pb-safe">
      <div className="w-full max-w-sm bg-white rounded-3xl border border-slate-200 shadow-xl p-6 text-center space-y-4 my-auto">
        <div className={`w-14 h-14 rounded-2xl ${iconBg} flex items-center justify-center mx-auto`}>
          {icon}
        </div>
        <div className="space-y-1.5">
          <h1 className="font-display font-bold text-lg text-slate-900">{title}</h1>
          <p className="text-xs text-slate-600 leading-relaxed">{desc}</p>
        </div>

        {user?.email && (
          <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 truncate">
            {user.email}
          </div>
        )}

        {notice && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700 font-medium">
            {notice}
          </div>
        )}

        <div className="space-y-2 pt-1">
          {mode === 'unverified' && (
            <>
              <button
                onClick={() =>
                  handleAction(refreshUserVerification, 'Đã làm mới trạng thái xác minh email.')
                }
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                Tôi đã xác minh email
              </button>
              <button
                onClick={() =>
                  handleAction(resendVerificationEmail, 'Đã gửi lại email xác minh.')
                }
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-60"
              >
                Gửi lại email xác minh
              </button>
            </>
          )}

          {(mode === 'pending' || mode === 'locked' || mode === 'error') && (
            <button
              onClick={() => handleAction(refreshProfile, 'Đã kiểm tra lại trạng thái tài khoản.')}
              disabled={busy}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
              Kiểm tra lại trạng thái
            </button>
          )}

          <button
            onClick={() => void signOut()}
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-100"
          >
            <LogOut size={14} /> Đăng xuất
          </button>
        </div>
      </div>
    </div>
  );
};
