import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { FIREBASE_DATABASE_ID, FIREBASE_PROJECT_ID } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  props: { children: React.ReactNode };
  state: ErrorBoundaryState;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.props = props;
    this.state = { hasError: false, message: '', isQuotaError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Đã xảy ra lỗi không mong muốn. Vui lòng tải lại trang.';
    let isQuotaError = false;
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        const raw = String(parsed.error);
        if (raw.includes('Quota exceeded')) {
          isQuotaError = true;
          message =
            'Đã đạt giới hạn miễn phí hàng ngày của cơ sở dữ liệu. Hạn mức sẽ đặt lại vào ngày hôm sau.';
        } else if (raw.includes('Missing or insufficient permissions')) {
          message =
            'Bạn không có quyền thực hiện thao tác này hoặc tài khoản chưa được cấp quyền.';
        } else {
          message = raw;
        }
      }
    } catch {
      if (error.message.includes('Quota exceeded')) {
        isQuotaError = true;
        message =
          'Đã đạt giới hạn miễn phí hàng ngày của cơ sở dữ liệu. Hạn mức sẽ đặt lại vào ngày hôm sau.';
      }
    }
    return { hasError: true, message, isQuotaError };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const upgradeUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`;

    return (
      <div className="min-h-[100dvh] bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-sm w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <AlertTriangle size={24} />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display font-bold text-base text-slate-900">
              Không thể tiếp tục
            </h1>
            <p className="text-xs text-slate-600 leading-relaxed">{this.state.message}</p>
          </div>
          {this.state.isQuotaError && (
            <a
              href={upgradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full py-2.5 px-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold hover:bg-amber-100 transition"
            >
              Xem hạn mức trên Firebase Console
            </a>
          )}
          <button
            onClick={() => {
              if (typeof window.__CLEAR_APP_CACHE_AND_RELOAD__ === 'function') {
                window.__CLEAR_APP_CACHE_AND_RELOAD__();
              } else {
                window.location.reload();
              }
            }}
            className="w-full min-h-[44px] bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 hover:bg-slate-800 transition"
          >
            <RefreshCw size={14} /> Tải lại & làm mới bộ nhớ đệm
          </button>
        </div>
      </div>
    );
  }
}
