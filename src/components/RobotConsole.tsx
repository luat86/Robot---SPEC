import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CornerDownLeft,
  ExternalLink,
  FilePlus2,
  Loader2,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  DocumentAuditResult,
  GroundingSource,
  QCSession,
  SavedStandard,
  StandardStatus,
} from '../types/qc';

interface RobotCommandDef {
  name: string;
  usage: string;
  description: string;
  category: 'local' | 'server' | 'ai';
  example: string;
  needsArg?: boolean;
}

const ROBOT_COMMANDS: RobotCommandDef[] = [
  {
    name: '/help',
    usage: '/help',
    description: 'Xem toàn bộ lệnh robot & hướng dẫn nhanh',
    category: 'server',
    example: '/help',
  },
  {
    name: '/checklist',
    usage: '/checklist <hạng mục>',
    description: 'Tạo bảng Spec & checklist QA/QC 5 cột chuẩn TCVN',
    category: 'ai',
    example: '/checklist Bê tông dầm sàn mác 300',
    needsArg: true,
  },
  {
    name: '/tcvn',
    usage: '/tcvn <mã/từ khóa>',
    description: 'Kiểm tra hiệu lực TCVN / QCVN hiện hành',
    category: 'ai',
    example: '/tcvn TCVN 4453:1995',
    needsArg: true,
  },
  {
    name: '/audit',
    usage: '/audit [nội dung]',
    description: 'Rà soát tiêu chuẩn cũ trong hồ sơ đang mở',
    category: 'ai',
    example: '/audit',
  },
  {
    name: '/calc',
    usage: '/calc <biểu thức>',
    description: 'Tính nhanh khối lượng, diện tích, sai số',
    category: 'server',
    example: '/calc (12.5 * 4.2) * 0.15',
    needsArg: true,
  },
  {
    name: '/new',
    usage: '/new [tiêu đề]',
    description: 'Tạo nhanh hồ sơ QA/QC mới',
    category: 'local',
    example: '/new KIỂM TRA CỐT THÉP SÀN',
  },
  {
    name: '/project',
    usage: '/project <tên> | <hạng mục>',
    description: 'Cập nhật tên dự án & hạng mục hiện tại',
    category: 'local',
    example: '/project Chung cư Sunrise | Phần thô tầng 5',
    needsArg: true,
  },
  {
    name: '/list',
    usage: '/list',
    description: 'Liệt kê các hồ sơ đã lưu',
    category: 'local',
    example: '/list',
  },
  {
    name: '/open',
    usage: '/open <STT hoặc từ khóa>',
    description: 'Chuyển nhanh sang một hồ sơ đã lưu',
    category: 'local',
    example: '/open 1',
    needsArg: true,
  },
  {
    name: '/stamp',
    usage: '/stamp checked|approved|none',
    description: 'Đóng dấu kiểm tra/phê duyệt tài liệu mới nhất',
    category: 'local',
    example: '/stamp approved',
    needsArg: true,
  },
  {
    name: '/csv',
    usage: '/csv',
    description: 'Xuất bảng thông số hiện tại ra file Excel CSV',
    category: 'local',
    example: '/csv',
  },
  {
    name: '/print',
    usage: '/print',
    description: 'Mở hộp thoại In / Lưu PDF khổ A4',
    category: 'local',
    example: '/print',
  },
  {
    name: '/status',
    usage: '/status',
    description: 'Kiểm tra trạng thái bot & cấu hình Vercel',
    category: 'server',
    example: '/status',
  },
  {
    name: '/ping',
    usage: '/ping',
    description: 'Kiểm tra độ trễ phản hồi máy chủ',
    category: 'server',
    example: '/ping',
  },
  {
    name: '/clear',
    usage: '/clear',
    description: 'Xóa lịch sử màn hình lệnh',
    category: 'local',
    example: '/clear',
  },
];

const QUICK_CHIPS = [
  '/help',
  '/checklist',
  '/tcvn',
  '/audit',
  '/calc',
  '/new',
  '/project',
  '/stamp',
  '/status',
];

const CATEGORY_META: Record<RobotCommandDef['category'], { label: string; badge: string }> = {
  local: { label: 'Ứng dụng', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  server: { label: 'Máy chủ', badge: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  ai: { label: 'AI', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

interface StandardCandidate {
  code: string;
  name: string;
  status?: string;
  statusLabel?: string;
  replacedBy?: string;
  summary?: string;
}

interface LogEntry {
  id: string;
  role: 'user' | 'bot';
  text: string;
  ok?: boolean;
  kind?: string;
  latencyMs?: number;
  title?: string;
  sources?: GroundingSource[];
  standards?: StandardCandidate[];
  audit?: DocumentAuditResult;
  timestamp: number;
}

export interface RobotConsoleProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: QCSession[];
  currentSession: QCSession | null;
  savedStandards: SavedStandard[];
  getIdToken: () => Promise<string>;
  consumeQuota: () => Promise<{ ok: boolean; reason?: string }>;
  onCreateSession: (title?: string) => string;
  onSelectSession: (id: string) => void;
  onUpdateProject: (name: string, category: string) => void;
  onStampLatest: (stamp: 'CHECKED' | 'APPROVED' | 'NONE') => boolean;
  onExportLatestCsv: () => boolean;
  onPrint: () => void;
  onInsertDocument: (title: string, content: string, sources?: GroundingSource[]) => void;
  onSaveStandard: (item: Omit<SavedStandard, 'id' | 'updatedAt'>) => void;
  onApplyAudit: (docId: string, audit: DocumentAuditResult) => void;
}

const VALID_STATUSES: StandardStatus[] = ['VALID', 'REPLACED', 'AMENDED', 'MISSING', 'UNKNOWN'];

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const makeId = () => Math.random().toString(36).slice(2, 10);

const INITIAL_WELCOME: LogEntry = {
  id: 'welcome',
  role: 'bot',
  ok: true,
  kind: 'text',
  text:
    'Xin chào! Tôi là Robot lệnh AI - SPEC.\n' +
    'Gõ / để xem gợi ý lệnh tự động hoặc bấm nhanh các nút phía trên (ví dụ: /checklist Bê tông mác 300, /tcvn 4453:1995, /calc 12.5 * 4.2 * 0.15).',
  timestamp: Date.now(),
};

export const RobotConsole: React.FC<RobotConsoleProps> = ({
  isOpen,
  onClose,
  sessions,
  currentSession,
  savedStandards,
  getIdToken,
  consumeQuota,
  onCreateSession,
  onSelectSession,
  onUpdateProject,
  onStampLatest,
  onExportLatestCsv,
  onPrint,
  onInsertDocument,
  onSaveStandard,
  onApplyAudit,
}) => {
  const [command, setCommand] = useState('');
  const [entries, setEntries] = useState<LogEntry[]>([INITIAL_WELCOME]);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [isRunning, setIsRunning] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(0);
  const [savedCodes, setSavedCodes] = useState<Record<string, boolean>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [entries, isRunning]);

  const suggestions = useMemo(() => {
    const trimmed = command.trimStart();
    if (!trimmed.startsWith('/') || trimmed.includes(' ')) return [];
    const prefix = trimmed.toLowerCase();
    return ROBOT_COMMANDS.filter((c) => c.name.startsWith(prefix)).slice(0, 7);
  }, [command]);

  useEffect(() => {
    setActiveSuggestIdx(0);
  }, [suggestions.length, command]);

  const pushEntry = (entry: Omit<LogEntry, 'id' | 'timestamp'>) => {
    setEntries((prev) => [
      ...prev.slice(-80),
      { ...entry, id: makeId(), timestamp: Date.now() },
    ]);
  };

  const applySuggestion = (def: RobotCommandDef) => {
    const next = def.needsArg ? `${def.name} ` : def.name;
    setCommand(next);
    inputRef.current?.focus();
  };

  const getLatestModelMessage = () => {
    if (!currentSession) return null;
    for (let i = currentSession.messages.length - 1; i >= 0; i--) {
      if (currentSession.messages[i].role === 'model') return currentSession.messages[i];
    }
    return null;
  };

  const executeCommand = async (rawInput?: string) => {
    const raw = (rawInput !== undefined ? rawInput : command).trim();
    if (!raw || isRunning) return;

    setCommand('');
    setHistory((prev) => [raw, ...prev.filter((h) => h !== raw)].slice(0, 30));
    setHistoryIdx(-1);
    pushEntry({ role: 'user', text: raw });

    // Parse slash command
    let cmd = '';
    let args = '';
    if (raw.startsWith('/')) {
      const spaceIdx = raw.search(/\s/);
      if (spaceIdx === -1) cmd = raw.toLowerCase();
      else {
        cmd = raw.slice(0, spaceIdx).toLowerCase();
        args = raw.slice(spaceIdx + 1).trim();
      }
    }

    // ---------------- Local instant workspace commands ----------------
    if (cmd === '/clear') {
      setEntries([INITIAL_WELCOME]);
      return;
    }

    if (cmd === '/help') {
      const lines = ROBOT_COMMANDS.map((c) => `• ${c.usage} — ${c.description}`).join('\n');
      pushEntry({
        role: 'bot',
        ok: true,
        kind: 'help',
        text: `Danh sách ${ROBOT_COMMANDS.length} lệnh khả dụng:\n${lines}`,
      });
      return;
    }

    if (cmd === '/new') {
      const id = onCreateSession(args || undefined);
      pushEntry({
        role: 'bot',
        ok: true,
        text: `Đã tạo hồ sơ mới${args ? `: "${args.toUpperCase()}"` : ''} (mã: ${id}).`,
      });
      return;
    }

    if (cmd === '/project') {
      if (!args) {
        pushEntry({
          role: 'bot',
          ok: false,
          text: 'Cú pháp: /project <Tên dự án> | <Hạng mục>',
        });
        return;
      }
      const parts = args.split('|').map((s) => s.trim());
      const pName = (parts[0] || '').toUpperCase();
      const pCat = (parts[1] || '').toUpperCase();
      onUpdateProject(pName, pCat);
      pushEntry({
        role: 'bot',
        ok: true,
        text: `Đã cập nhật dự án: ${pName || '(trống)'}${pCat ? ` — Hạng mục: ${pCat}` : ''}.`,
      });
      return;
    }

    if (cmd === '/list') {
      if (sessions.length === 0) {
        pushEntry({ role: 'bot', ok: true, text: 'Chưa có hồ sơ nào được lưu.' });
        return;
      }
      const lines = sessions.slice(0, 15).map(
        (s, idx) => `${idx + 1}. ${s.title}${s.id === currentSession?.id ? ' (đang mở)' : ''}`
      );
      pushEntry({
        role: 'bot',
        ok: true,
        text: `Danh sách hồ sơ (${sessions.length}):\n${lines.join('\n')}\nDùng /open <STT hoặc từ khóa> để mở.`,
      });
      return;
    }

    if (cmd === '/open') {
      if (!args) {
        pushEntry({ role: 'bot', ok: false, text: 'Vui lòng nhập STT hoặc từ khóa. Ví dụ: /open 1' });
        return;
      }
      const num = Number.parseInt(args, 10);
      let match: QCSession | undefined;
      if (String(num) === args && num >= 1 && num <= sessions.length) {
        match = sessions[num - 1];
      } else {
        const q = args.toLowerCase();
        match = sessions.find((s) => s.title.toLowerCase().includes(q));
      }
      if (!match) {
        pushEntry({ role: 'bot', ok: false, text: `Không tìm thấy hồ sơ khớp với "${args}".` });
        return;
      }
      onSelectSession(match.id);
      pushEntry({ role: 'bot', ok: true, text: `Đã mở hồ sơ: "${match.title}".` });
      return;
    }

    if (cmd === '/stamp') {
      const normalized = args.toLowerCase();
      let target: 'CHECKED' | 'APPROVED' | 'NONE' | null = null;
      if (normalized === 'checked' || normalized === 'kiemtra' || normalized === 'kt') {
        target = 'CHECKED';
      } else if (normalized === 'approved' || normalized === 'pheduyet' || normalized === 'pd') {
        target = 'APPROVED';
      } else if (normalized === 'none' || normalized === 'xoa' || normalized === 'clear') {
        target = 'NONE';
      }
      if (!target) {
        pushEntry({
          role: 'bot',
          ok: false,
          text: 'Cú pháp: /stamp checked | approved | none',
        });
        return;
      }
      const ok = onStampLatest(target);
      pushEntry({
        role: 'bot',
        ok,
        text: ok
          ? `Đã cập nhật dấu hồ sơ mới nhất: ${
              target === 'CHECKED' ? 'ĐÃ KIỂM TRA' : target === 'APPROVED' ? 'ĐÃ PHÊ DUYỆT' : 'BỎ DẤU'
            }.`
          : 'Không có tài liệu A4 nào trong hồ sơ hiện tại để đóng dấu.',
      });
      return;
    }

    if (cmd === '/csv') {
      const ok = onExportLatestCsv();
      pushEntry({
        role: 'bot',
        ok,
        text: ok
          ? 'Đã xuất bảng thông số hiện tại sang file CSV.'
          : 'Chưa có bảng thông số A4 nào để xuất CSV.',
      });
      return;
    }

    if (cmd === '/print') {
      if (!currentSession) {
        pushEntry({ role: 'bot', ok: false, text: 'Hãy mở một hồ sơ trước khi in PDF.' });
        return;
      }
      onClose();
      setTimeout(() => onPrint(), 150);
      return;
    }

    // ---------------- Server / AI commands via POST /api/bot ----------------
    const isAiCommand = cmd === '/checklist' || cmd === '/tcvn' || cmd === '/audit' || !cmd;
    setIsRunning(true);

    try {
      if (isAiCommand) {
        const quota = await consumeQuota();
        if (!quota.ok) {
          pushEntry({
            role: 'bot',
            ok: false,
            text: quota.reason || 'Bạn đã dùng hết hạn mức hôm nay.',
          });
          return;
        }
      }

      const idToken = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;

      const latestDoc = getLatestModelMessage();
      const response = await fetch('/api/bot', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          command: raw,
          title: currentSession?.title || '',
          context: cmd === '/audit' && !args && latestDoc ? latestDoc.content : '',
          customStandards: savedStandards.map((s) => ({ code: s.code, name: s.name })),
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        pushEntry({
          role: 'bot',
          ok: false,
          text: data?.error || `Lỗi máy chủ (${response.status}).`,
        });
        return;
      }

      pushEntry({
        role: 'bot',
        ok: data?.ok !== false,
        kind: data?.kind || 'text',
        text: data?.reply || 'Đã thực thi xong.',
        latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : undefined,
        title: typeof data?.title === 'string' ? data.title : undefined,
        sources: Array.isArray(data?.sources) ? data.sources : undefined,
        standards: Array.isArray(data?.standards) ? data.standards : undefined,
        audit: data?.audit || undefined,
      });
    } catch (err: any) {
      pushEntry({
        role: 'bot',
        ok: false,
        text: !navigator.onLine
          ? 'Thiết bị đang ngoại tuyến. Vui lòng kết nối mạng để thực thi lệnh máy chủ.'
          : err?.message || 'Không thể kết nối tới /api/bot.',
      });
    } finally {
      setIsRunning(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveSuggestIdx((i) => (i + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveSuggestIdx((i) => (i - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        applySuggestion(suggestions[activeSuggestIdx]);
        return;
      }
      if (e.key === 'Enter' && command.trim().startsWith('/') && !command.trim().includes(' ')) {
        const exact = ROBOT_COMMANDS.find((c) => c.name === command.trim().toLowerCase());
        if (!exact) {
          e.preventDefault();
          applySuggestion(suggestions[activeSuggestIdx]);
          return;
        }
      }
    } else {
      if (e.key === 'ArrowUp' && history.length > 0) {
        e.preventDefault();
        const nextIdx = Math.min(history.length - 1, historyIdx + 1);
        setHistoryIdx(nextIdx);
        setCommand(history[nextIdx]);
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIdx <= 0) {
          setHistoryIdx(-1);
          setCommand('');
        } else {
          const nextIdx = historyIdx - 1;
          setHistoryIdx(nextIdx);
          setCommand(history[nextIdx]);
        }
        return;
      }
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      void executeCommand();
    }
  };

  const handleSaveOneStandard = (std: StandardCandidate) => {
    const status: StandardStatus = VALID_STATUSES.includes(std.status as StandardStatus)
      ? (std.status as StandardStatus)
      : 'UNKNOWN';
    onSaveStandard({
      code: std.code,
      name: std.name,
      status,
      statusLabel: std.statusLabel || 'Còn hiệu lực',
      note: std.replacedBy ? `Thay thế bởi: ${std.replacedBy}` : std.summary || '',
    });
    setSavedCodes((prev) => ({ ...prev, [std.code.toUpperCase()]: true }));
  };

  if (!isOpen) return null;

  const latestModelMsg = getLatestModelMessage();

  return (
    <div
      className="no-print fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 text-slate-100 rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-2xl h-[88dvh] sm:h-[78vh] flex flex-col overflow-hidden border-t sm:border border-slate-700/80 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-700 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0" />

        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shrink-0">
              <Bot size={19} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm text-white truncate">
                Robot Lệnh AI - SPEC
              </h3>
              <p className="text-[11px] text-slate-400 truncate font-mono">
                /api/bot · Gõ / để gọi lệnh · Ctrl+K
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setEntries([INITIAL_WELCOME])}
              className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition"
              title="Xóa màn hình lệnh"
              aria-label="Xóa màn hình lệnh"
            >
              <Trash2 size={15} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition"
              aria-label="Đóng cửa sổ Robot"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Quick Command Chips */}
        <div className="px-3.5 py-2 border-b border-slate-800/90 bg-slate-900/60 flex items-center gap-1.5 overflow-x-auto scroll-touch shrink-0">
          {QUICK_CHIPS.map((chipName) => {
            const def = ROBOT_COMMANDS.find((c) => c.name === chipName);
            if (!def) return null;
            return (
              <button
                key={chipName}
                type="button"
                onClick={() => {
                  if (def.needsArg) {
                    setCommand(`${def.name} `);
                    inputRef.current?.focus();
                  } else {
                    void executeCommand(def.name);
                  }
                }}
                disabled={isRunning}
                className="min-h-[30px] px-2.5 rounded-lg bg-slate-800 hover:bg-emerald-600/25 border border-slate-700 hover:border-emerald-500/60 text-emerald-300 text-[11px] font-mono font-semibold whitespace-nowrap transition disabled:opacity-40"
              >
                {chipName}
              </button>
            );
          })}
        </div>

        {/* Output Console */}
        <div className="flex-1 overflow-y-auto scroll-touch p-3.5 sm:p-4 space-y-3 bg-slate-950">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className={`flex flex-col ${entry.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {entry.role === 'user' ? (
                <div className="bg-emerald-600 text-white px-3.5 py-2 rounded-2xl rounded-tr-sm text-xs font-mono font-medium max-w-[88%] whitespace-pre-wrap break-words">
                  {entry.text}
                </div>
              ) : (
                <div
                  className={`w-full max-w-[96%] rounded-2xl rounded-tl-sm px-3.5 py-2.5 border text-xs leading-relaxed space-y-2.5 ${
                    entry.ok === false
                      ? 'bg-red-950/50 border-red-800/70 text-red-100'
                      : 'bg-slate-900 border-slate-800 text-slate-100'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words font-sans">{entry.text}</div>

                  {/* Action button for generated A4 QA/QC document */}
                  {entry.kind === 'document' && entry.ok !== false && (
                    <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onInsertDocument(
                            entry.title || 'HỒ SƠ TỪ ROBOT',
                            entry.text,
                            entry.sources
                          );
                          onClose();
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                      >
                        <FilePlus2 size={14} /> Đưa vào hồ sơ A4
                      </button>
                    </div>
                  )}

                  {/* Save buttons for /tcvn standards */}
                  {entry.kind === 'standards' &&
                    Array.isArray(entry.standards) &&
                    entry.standards.length > 0 && (
                      <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                        {entry.standards.slice(0, 6).map((std) => {
                          const saved = savedCodes[std.code.toUpperCase()];
                          return (
                            <button
                              key={std.code}
                              type="button"
                              disabled={saved}
                              onClick={() => handleSaveOneStandard(std)}
                              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 transition ${
                                saved
                                  ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-300'
                                  : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                              }`}
                            >
                              <Save size={12} />
                              {saved ? `Đã lưu ${std.code}` : `Lưu ${std.code}`}
                            </button>
                          );
                        })}
                      </div>
                    )}

                  {/* Apply audit button */}
                  {entry.kind === 'audit' && entry.audit && latestModelMsg && (
                    <div className="pt-2 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          onApplyAudit(latestModelMsg.id, entry.audit!);
                          pushEntry({
                            role: 'bot',
                            ok: true,
                            text: 'Đã gắn kết quả rà soát TCVN vào tài liệu A4 đang mở.',
                          });
                        }}
                        className="min-h-[34px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                      >
                        <ShieldCheck size={14} /> Áp dụng vào tài liệu đang mở
                      </button>
                    </div>
                  )}

                  {/* Grounding sources (strictly http/https) */}
                  {Array.isArray(entry.sources) && entry.sources.length > 0 && (
                    <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap gap-2">
                      {entry.sources
                        .filter((s) => isSafeHttpUrl(s.uri))
                        .slice(0, 4)
                        .map((src, idx) => (
                          <a
                            key={idx}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:underline max-w-[220px] truncate"
                          >
                            <ExternalLink size={10} className="shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                    </div>
                  )}

                  {typeof entry.latencyMs === 'number' && (
                    <div className="text-[10px] text-slate-500 font-mono">
                      {entry.latencyMs} ms
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {isRunning && (
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-mono px-1">
              <Loader2 size={14} className="animate-spin" />
              Đang thực thi lệnh trên máy chủ...
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Autocomplete Dropdown + Command Input */}
        <div className="relative border-t border-slate-800 bg-slate-900 p-3 shrink-0">
          {suggestions.length > 0 && (
            <div className="absolute left-3 right-3 bottom-full mb-1.5 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden max-h-60 overflow-y-auto">
              {suggestions.map((def, idx) => {
                const meta = CATEGORY_META[def.category];
                return (
                  <button
                    key={def.name}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applySuggestion(def);
                    }}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition ${
                      idx === activeSuggestIdx
                        ? 'bg-emerald-600/20 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-emerald-400">{def.usage}</span>
                      <p className="text-[11px] text-slate-400 truncate">{def.description}</p>
                    </div>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 font-medium ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center gap-2 bg-slate-950 border border-slate-700 focus-within:border-emerald-500 rounded-xl px-3 py-1.5 transition">
            <Terminal size={16} className="text-emerald-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isRunning}
              placeholder="Nhập lệnh (vd: /checklist Bê tông, /tcvn 4453, /calc 5*8)..."
              className="flex-1 min-w-0 bg-transparent text-base sm:text-xs font-mono text-white placeholder:text-slate-500 outline-none py-1.5"
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              onClick={() => void executeCommand()}
              disabled={isRunning || !command.trim()}
              className="min-h-[36px] min-w-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center transition disabled:opacity-40 shrink-0"
              aria-label="Thực thi lệnh"
              title="Thực thi lệnh (Enter)"
            >
              <CornerDownLeft size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
