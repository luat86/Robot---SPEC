import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Users,
  X,
  Package,
  Copy,
  Check,
  Building2,
  Bot,
} from 'lucide-react';
import {
  OperationType,
  clampStr,
  db,
  getUtcDateString,
  handleFirestoreError,
} from '../lib/firebase';
import { AccountStatus, UserProfile } from '../contexts/AuthContext';

interface AdminPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

const STATUS_META: Record<AccountStatus, { label: string; className: string }> = {
  active: {
    label: 'Hoạt động',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  pending: {
    label: 'Chờ duyệt',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  locked: {
    label: 'Đã khóa',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

const STANDALONE_ENV_TEMPLATE = `APP_MODE=standalone
VITE_APP_MODE=standalone
GEMINI_API_KEY=YOUR_COMPANY_GEMINI_API_KEY
VITE_APP_TITLE=AI - SPEC
VITE_COMPANY_NAME=Cong Ty Xay Dung ABC
APP_URL=https://qaqc.congtyabc.vn`;

const VERCEL_BOT_ENV_TEMPLATE = `APP_MODE=standalone
VITE_APP_MODE=standalone
GEMINI_API_KEY=YOUR_GEMINI_API_KEY
BOT_WEBHOOK_SECRET=YOUR_LONG_RANDOM_SECRET
VITE_APP_TITLE=AI - SPEC`;

const VERCEL_BOT_CURL = `curl -X POST https://your-app.vercel.app/api/bot \\
  -H "Content-Type: application/json" \\
  -H "X-Bot-Secret: YOUR_LONG_RANDOM_SECRET" \\
  -d '{"command":"/tcvn TCVN 4453:1995"}'`;

export const AdminPanel: React.FC<AdminPanelProps> = ({ isOpen, onClose }) => {
  const [adminTab, setAdminTab] = useState<'users' | 'standalone' | 'vercel'>('users');
  const [copiedEnv, setCopiedEnv] = useState(false);
  const [copiedBotEnv, setCopiedBotEnv] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [filter, setFilter] = useState<'all' | AccountStatus>('all');
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { dailyLimit: string; note: string }>>({});

  const copyText = async (text: string, onDone: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    onDone(true);
    setTimeout(() => onDone(false), 2000);
  };

  const handleCopyEnv = async () => copyText(STANDALONE_ENV_TEMPLATE, setCopiedEnv);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    const path = 'users';
    try {
      const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
      const snap = await getDocs(q);
      const list: UserProfile[] = snap.docs.map((d) => {
        const data = d.data();
        const status: AccountStatus =
          data.status === 'active' || data.status === 'locked' ? data.status : 'pending';
        return {
          uid: d.id,
          email: typeof data.email === 'string' ? data.email : '',
          displayName: typeof data.displayName === 'string' ? data.displayName : '',
          photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
          status,
          dailyLimit: typeof data.dailyLimit === 'number' ? data.dailyLimit : 0,
          usedToday: typeof data.usedToday === 'number' ? data.usedToday : 0,
          lastUsageDate:
            typeof data.lastUsageDate === 'string' ? data.lastUsageDate : getUtcDateString(),
          totalUsed: typeof data.totalUsed === 'number' ? data.totalUsed : 0,
          note: typeof data.note === 'string' ? data.note : '',
          createdAtMs:
            data.createdAt && typeof data.createdAt.toMillis === 'function'
              ? data.createdAt.toMillis()
              : Date.now(),
          updatedAtMs:
            data.updatedAt && typeof data.updatedAt.toMillis === 'function'
              ? data.updatedAt.toMillis()
              : Date.now(),
        };
      });
      setUsers(list);
      const nextDrafts: Record<string, { dailyLimit: string; note: string }> = {};
      list.forEach((u) => {
        nextDrafts[u.uid] = { dailyLimit: String(u.dailyLimit), note: u.note };
      });
      setDrafts(nextDrafts);
    } catch (err) {
      setError('Không thể tải danh sách tài khoản. Hãy chắc chắn bạn đang đăng nhập bằng tài khoản Admin.');
      handleFirestoreError(err, OperationType.LIST, path);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void fetchUsers();
    }
  }, [isOpen, fetchUsers]);

  const updateUser = async (
    target: UserProfile,
    patch: Partial<Pick<UserProfile, 'status' | 'dailyLimit' | 'usedToday' | 'lastUsageDate' | 'note'>>
  ) => {
    setSavingUid(target.uid);
    setError(null);
    const path = `users/${target.uid}`;
    try {
      const payload: Record<string, any> = { updatedAt: serverTimestamp() };
      if (patch.status !== undefined) payload.status = patch.status;
      if (patch.dailyLimit !== undefined) {
        payload.dailyLimit = Math.min(10000, Math.max(0, Math.floor(patch.dailyLimit)));
      }
      if (patch.usedToday !== undefined) {
        payload.usedToday = Math.min(10000, Math.max(0, Math.floor(patch.usedToday)));
      }
      if (patch.lastUsageDate !== undefined) {
        payload.lastUsageDate = patch.lastUsageDate;
      }
      if (patch.note !== undefined) {
        payload.note = clampStr(patch.note, 500);
      }

      await updateDoc(doc(db, 'users', target.uid), payload);
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? {
                ...u,
                ...patch,
                dailyLimit:
                  payload.dailyLimit !== undefined ? payload.dailyLimit : u.dailyLimit,
                usedToday: payload.usedToday !== undefined ? payload.usedToday : u.usedToday,
                note: payload.note !== undefined ? payload.note : u.note,
              }
            : u
        )
      );
    } catch (err) {
      setError('Không thể cập nhật tài khoản.');
      handleFirestoreError(err, OperationType.UPDATE, path);
    } finally {
      setSavingUid(null);
    }
  };

  const today = getUtcDateString();
  const counts = useMemo(() => {
    return {
      all: users.length,
      active: users.filter((u) => u.status === 'active').length,
      pending: users.filter((u) => u.status === 'pending').length,
      locked: users.filter((u) => u.status === 'locked').length,
    };
  }, [users]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return users.filter((u) => {
      if (filter !== 'all' && u.status !== filter) return false;
      if (!q) return true;
      return (
        u.email.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.note.toLowerCase().includes(q)
      );
    });
  }, [users, filter, searchText]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-4xl h-[92dvh] sm:h-[85vh] flex flex-col overflow-hidden border-t sm:border border-slate-200 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0" />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Shield size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm text-slate-900 truncate">
                Quản lý Khách hàng & Hạn mức
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                Cấp quyền, khóa tài khoản và giới hạn lượt tạo hồ sơ mỗi ngày
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => void fetchUsers()}
              disabled={loading}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              title="Tải lại"
              aria-label="Tải lại danh sách"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200"
              aria-label="Đóng"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Mode Tabs: SaaS Customers vs Standalone Deployment */}
        <div className="flex border-b border-slate-200 bg-white px-4 sm:px-5 gap-4 shrink-0 overflow-x-auto">
          <button
            onClick={() => setAdminTab('users')}
            className={`min-h-[42px] text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition ${
              adminTab === 'users'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Users size={14} /> Khách hàng (Link chung)
          </button>
          <button
            onClick={() => setAdminTab('standalone')}
            className={`min-h-[42px] text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition ${
              adminTab === 'standalone'
                ? 'border-indigo-600 text-indigo-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Package size={14} /> Gói Bán Đứt (Bản riêng)
          </button>
          <button
            onClick={() => setAdminTab('vercel')}
            className={`min-h-[42px] text-xs font-semibold border-b-2 flex items-center gap-1.5 whitespace-nowrap transition ${
              adminTab === 'vercel'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bot size={14} /> Robot / Vercel
          </button>
        </div>

        {adminTab === 'vercel' ? (
          <div className="flex-1 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4 bg-slate-50/70">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-700">
                <Bot size={18} />
                <h4 className="font-display font-bold text-sm text-slate-900">
                  Cấu hình Robot tương tác trên Vercel (/api/bot)
                </h4>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                File <strong>vercel.json</strong> đã được cấu hình chạy Serverless Functions (
                <span className="font-mono">maxDuration: 60s</span>), header bảo mật và route{' '}
                <span className="font-mono">/api/bot</span> hỗ trợ lệnh tương tác từ giao diện web
                hoặc webhook bên ngoài.
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h5 className="text-xs font-bold text-slate-900">Biến môi trường Vercel</h5>
                  <p className="text-[11px] text-slate-500">
                    Đặt trong Vercel → Settings → Environment Variables (không dùng tiền tố VITE_ cho secret)
                  </p>
                </div>
                <button
                  onClick={() => void copyText(VERCEL_BOT_ENV_TEMPLATE, setCopiedBotEnv)}
                  className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {copiedBotEnv ? <Check size={13} /> : <Copy size={13} />}
                  {copiedBotEnv ? 'Đã sao chép' : 'Sao chép .env'}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] overflow-x-auto leading-relaxed font-mono">
                {VERCEL_BOT_ENV_TEMPLATE}
              </pre>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h5 className="text-xs font-bold text-slate-900">Thử nghiệm gọi Webhook Robot</h5>
                  <p className="text-[11px] text-slate-500">
                    Xem danh sách lệnh công khai bằng <span className="font-mono">GET /api/bot</span>, thực thi bằng{' '}
                    <span className="font-mono">POST /api/bot</span>
                  </p>
                </div>
                <button
                  onClick={() => void copyText(VERCEL_BOT_CURL, setCopiedCurl)}
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {copiedCurl ? <Check size={13} /> : <Copy size={13} />}
                  {copiedCurl ? 'Đã sao chép' : 'Sao chép cURL'}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] overflow-x-auto leading-relaxed font-mono">
                {VERCEL_BOT_CURL}
              </pre>
            </div>
          </div>
        ) : adminTab === 'standalone' ? (
          <div className="flex-1 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4 bg-slate-50/70">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-center gap-2 text-indigo-700">
                <Building2 size={18} />
                <h4 className="font-display font-bold text-sm text-slate-900">
                  Triển khai bản riêng cho doanh nghiệp (không cần Firebase)
                </h4>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cùng một mã nguồn này có thể bàn giao trọn gói cho công ty xây dựng tự vận hành bằng{' '}
                <strong>GEMINI_API_KEY riêng</strong> trên server của họ. Không cần đăng nhập, không cần
                quản lý tài khoản trung tâm, hồ sơ lưu cục bộ trên trình duyệt kèm nút{' '}
                <strong>Xuất / Nhập file sao lưu (.json)</strong>.
              </p>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <h5 className="text-xs font-bold text-slate-900">
                    Biến môi trường cấu hình (.env)
                  </h5>
                  <p className="text-[11px] text-slate-500">
                    Dán vào Vercel / Cloud Run / VPS của khách hàng (xem thêm file DEPLOY_STANDALONE.md)
                  </p>
                </div>
                <button
                  onClick={() => void handleCopyEnv()}
                  className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  {copiedEnv ? <Check size={13} /> : <Copy size={13} />}
                  {copiedEnv ? 'Đã sao chép' : 'Sao chép mẫu .env'}
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] overflow-x-auto leading-relaxed font-mono">
                {STANDALONE_ENV_TEMPLATE}
              </pre>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h5 className="text-xs font-bold text-slate-900">Quy trình bàn giao nhanh (4 bước)</h5>
              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 leading-relaxed">
                <li>Tạo repo GitHub riêng hoặc copy mã nguồn (không kèm file .env có key thật).</li>
                <li>Deploy lên Vercel hoặc VPS/Cloud Run của doanh nghiệp (cổng 3000, npm run build && npm start).</li>
                <li>Thêm bộ biến môi trường phía trên và điền <strong>GEMINI_API_KEY</strong> riêng của khách.</li>
                <li>Tuỳ chọn sửa <strong>VITE_COMPANY_NAME</strong> để hiển thị tên công ty trên giao diện.</li>
              </ol>
            </div>
          </div>
        ) : (
        <>
        {/* Filter & Search Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-white space-y-2.5 shrink-0">
          <div className="grid grid-cols-4 gap-1.5 text-xs">
            {(
              [
                { id: 'all', label: 'Tất cả', count: counts.all },
                { id: 'active', label: 'Hoạt động', count: counts.active },
                { id: 'pending', label: 'Chờ duyệt', count: counts.pending },
                { id: 'locked', label: 'Đã khóa', count: counts.locked },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`min-h-[38px] px-2 rounded-xl border font-semibold transition flex items-center justify-center gap-1 text-[11px] sm:text-xs ${
                  filter === tab.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className="truncate">{tab.label}</span>
                <span className="tabular-nums opacity-80">{tab.count}</span>
              </button>
            ))}
          </div>

          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm theo email, tên hoặc ghi chú..."
              className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 text-base sm:text-xs focus:outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {/* User List */}
        <div className="flex-1 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-3 bg-slate-50/70">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400">
              <Loader2 size={26} className="animate-spin mb-2 text-slate-700" />
              <p className="text-xs font-semibold">Đang tải danh sách khách hàng...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-slate-400 space-y-2">
              <Users size={28} className="mx-auto opacity-60" />
              <p className="text-xs font-medium">Không tìm thấy tài khoản nào.</p>
            </div>
          ) : (
            filtered.map((u) => {
              const draft = drafts[u.uid] || { dailyLimit: String(u.dailyLimit), note: u.note };
              const usedDisplay = u.lastUsageDate === today ? u.usedToday : 0;
              const isSaving = savingUid === u.uid;
              const statusStyle = STATUS_META[u.status];

              return (
                <div
                  key={u.uid}
                  className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-sm space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {u.displayName || 'Người dùng'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusStyle.className}`}
                        >
                          {u.status === 'active' && <CheckCircle2 size={11} />}
                          {u.status === 'pending' && <Clock size={11} />}
                          {u.status === 'locked' && <Lock size={11} />}
                          {statusStyle.label}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate mt-0.5">{u.email}</p>
                      <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                        Hôm nay: <strong className="text-slate-800">{usedDisplay}</strong> / {u.dailyLimit} lượt · Tổng: {u.totalUsed} lượt
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {u.status !== 'active' && (
                        <button
                          onClick={() => void updateUser(u, { status: 'active' })}
                          disabled={isSaving}
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                        >
                          <CheckCircle2 size={13} /> Kích hoạt
                        </button>
                      )}
                      {u.status !== 'locked' && (
                        <button
                          onClick={() => void updateUser(u, { status: 'locked' })}
                          disabled={isSaving}
                          className="min-h-[36px] px-3 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                        >
                          <Lock size={13} /> Khóa
                        </button>
                      )}
                      <button
                        onClick={() =>
                          void updateUser(u, { usedToday: 0, lastUsageDate: today })
                        }
                        disabled={isSaving}
                        className="min-h-[36px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1 disabled:opacity-50"
                        title="Đặt lại lượt dùng hôm nay về 0"
                      >
                        <RotateCcw size={13} /> Reset lượt
                      </button>
                    </div>
                  </div>

                  {/* Quota limit & note editor */}
                  <div className="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Giới hạn / ngày
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        value={draft.dailyLimit}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [u.uid]: { ...draft, dailyLimit: e.target.value },
                          }))
                        }
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-base sm:text-xs font-semibold tabular-nums focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-7">
                      <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                        Ghi chú quản trị / lý do khóa
                      </label>
                      <input
                        type="text"
                        maxLength={500}
                        value={draft.note}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [u.uid]: { ...draft, note: e.target.value },
                          }))
                        }
                        placeholder="Ví dụ: Gói Pro 100 lượt/ngày..."
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-base sm:text-xs focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        onClick={() => {
                          const parsedLimit = Number.parseInt(draft.dailyLimit, 10);
                          void updateUser(u, {
                            dailyLimit: Number.isFinite(parsedLimit) ? parsedLimit : u.dailyLimit,
                            note: draft.note,
                          });
                        }}
                        disabled={isSaving}
                        className="w-full min-h-[38px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1 disabled:opacity-50"
                      >
                        {isSaving ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Save size={13} />
                        )}
                        Lưu
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        </>
        )}
      </div>
    </div>
  );
};
