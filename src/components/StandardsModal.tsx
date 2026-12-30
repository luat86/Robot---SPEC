import React, { useState, useEffect } from 'react';
import {
  X,
  Search,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  Plus,
  Trash2,
  Loader2,
  BookCheck,
  ArrowRight
} from 'lucide-react';
import {
  DocumentAuditResult,
  GroundingSource,
  SavedStandard,
  StandardLookupItem,
  StandardLookupResponse,
  StandardStatus
} from '../types/qc';
import { useAuth } from '../contexts/AuthContext';

const PRESET_STANDARDS = [
  'TCVN 4453:1995',
  'QCVN 06:2022/BXD',
  'QCVN 18:2021/BXD',
  'TCVN 1651:2018',
  'TCVN 9340:2012',
  'TCVN 4085:2011',
  'TCVN 5574:2018',
  'TCVN 9377-2:2012'
];

interface StandardsModalProps {
  isOpen: boolean;
  initialTab?: 'lookup' | 'saved' | 'audit';
  initialQuery?: string;
  onClose: () => void;
  savedStandards: SavedStandard[];
  onSaveStandard: (item: Omit<SavedStandard, 'id' | 'updatedAt'>) => void;
  onRemoveStandard: (id: string) => void;
  auditTargetDoc?: {
    id: string;
    title: string;
    content: string;
    audit?: DocumentAuditResult;
  } | null;
  onAuditComplete: (docId: string, audit: DocumentAuditResult) => void;
  onApplyDocumentUpdate: (docId: string, newContent: string, sources?: GroundingSource[]) => void;
}

const StatusBadge = ({ status, label }: { status: StandardStatus; label: string }) => {
  const styles: Record<StandardStatus, string> = {
    VALID: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    REPLACED: 'bg-red-50 text-red-700 border-red-200',
    AMENDED: 'bg-amber-50 text-amber-700 border-amber-200',
    MISSING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    UNKNOWN: 'bg-slate-100 text-slate-700 border-slate-200'
  };

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wide ${styles[status] || styles.UNKNOWN}`}>
      {status === 'VALID' && <CheckCircle2 size={11} />}
      {(status === 'REPLACED' || status === 'AMENDED' || status === 'MISSING') && <AlertTriangle size={11} />}
      {label}
    </span>
  );
};

export const StandardsModal: React.FC<StandardsModalProps> = ({
  isOpen,
  initialTab = 'lookup',
  initialQuery = '',
  onClose,
  savedStandards,
  onSaveStandard,
  onRemoveStandard,
  auditTargetDoc,
  onAuditComplete,
  onApplyDocumentUpdate
}) => {
  const { getIdToken, consumeQuota } = useAuth();
  const [activeTab, setActiveTab] = useState<'lookup' | 'saved' | 'audit'>(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [isSearching, setIsSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<StandardLookupResponse | null>(null);
  const [lookupSources, setLookupSources] = useState<GroundingSource[]>([]);

  const [isAuditing, setIsAuditing] = useState(false);
  const [isUpdatingDoc, setIsUpdatingDoc] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [manualCode, setManualCode] = useState('');
  const [manualName, setManualName] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (initialQuery) setQuery(initialQuery);
    }
  }, [isOpen, initialTab, initialQuery]);

  // Automatically trigger audit when opening audit tab if not audited yet
  useEffect(() => {
    if (isOpen && activeTab === 'audit' && auditTargetDoc && !auditTargetDoc.audit && !isAuditing) {
      runAudit(auditTargetDoc.id, auditTargetDoc.title, auditTargetDoc.content);
    }
  }, [isOpen, activeTab, auditTargetDoc?.id]);

  if (!isOpen) return null;

  const handleLookup = async (customQuery?: string) => {
    const q = (customQuery ?? query).trim();
    if (!q || isSearching) return;
    if (customQuery) setQuery(customQuery);

    const cacheKey = `qc_std_lookup_${q.toUpperCase()}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsedCache = JSON.parse(cached);
        setLookupResult(parsedCache.result || null);
        setLookupSources(Array.isArray(parsedCache.sources) ? parsedCache.sources : []);
        setLookupError(null);
        return;
      }
    } catch {}

    setIsSearching(true);
    setLookupError(null);

    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/standards', {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'lookup', query: q })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Lỗi tra cứu tiêu chuẩn.');
      }
      setLookupResult(data.result || null);
      setLookupSources(Array.isArray(data.sources) ? data.sources : []);
      try {
        sessionStorage.setItem(cacheKey, JSON.stringify({ result: data.result, sources: data.sources }));
      } catch {}
    } catch (err: any) {
      setLookupError(err?.message || 'Không thể kiểm tra tiêu chuẩn lúc này.');
    } finally {
      setIsSearching(false);
    }
  };

  const runAudit = async (docId: string, title: string, content: string) => {
    setIsAuditing(true);
    setAuditError(null);
    try {
      const quota = await consumeQuota();
      if (!quota.ok) {
        setAuditError(quota.reason || 'Không đủ hạn mức sử dụng hôm nay.');
        return;
      }
      const idToken = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/standards', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'audit_document',
          title,
          content,
          customStandards: savedStandards
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Lỗi rà soát tiêu chuẩn.');
      }
      if (data.audit) {
        onAuditComplete(docId, data.audit);
      }
    } catch (err: any) {
      setAuditError(err?.message || 'Không thể rà soát hồ sơ lúc này.');
    } finally {
      setIsAuditing(false);
    }
  };

  const handleUpdateDocument = async () => {
    if (!auditTargetDoc || isUpdatingDoc) return;
    setIsUpdatingDoc(true);
    setAuditError(null);
    try {
      const quota = await consumeQuota();
      if (!quota.ok) {
        setAuditError(quota.reason || 'Không đủ hạn mức sử dụng hôm nay.');
        return;
      }
      const idToken = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/standards', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'update_document',
          title: auditTargetDoc.title,
          content: auditTargetDoc.content,
          auditResult: auditTargetDoc.audit,
          customStandards: savedStandards
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Lỗi cập nhật hồ sơ.');
      }
      if (data.text) {
        onApplyDocumentUpdate(auditTargetDoc.id, data.text, data.sources);
        onClose();
      }
    } catch (err: any) {
      setAuditError(err?.message || 'Không thể cập nhật hồ sơ lúc này.');
    } finally {
      setIsUpdatingDoc(false);
    }
  };

  const handleSaveFromLookup = (item: StandardLookupItem) => {
    const codeToSave = item.status === 'REPLACED' && item.replacedBy ? item.replacedBy : item.code;
    onSaveStandard({
      code: codeToSave,
      name: item.name,
      status: item.status === 'REPLACED' && item.replacedBy ? 'VALID' : item.status,
      statusLabel: item.status === 'REPLACED' && item.replacedBy ? 'Còn hiệu lực (Bản mới)' : item.statusLabel,
      note: item.summary
    });
  };

  const handleAddManualStandard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onSaveStandard({
      code: manualCode.trim().toUpperCase(),
      name: manualName.trim() || 'Tiêu chuẩn áp dụng dự án',
      status: 'VALID',
      statusLabel: 'Còn hiệu lực'
    });
    setManualCode('');
    setManualName('');
  };

  const currentAudit = auditTargetDoc?.audit;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92dvh] sm:max-h-[88vh] flex flex-col overflow-hidden border-t sm:border border-slate-200 pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0" />
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm text-slate-900 truncate">
                Kiểm tra TCVN / QCVN
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                Đối chiếu hiệu lực hiện hành và cập nhật hồ sơ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200 transition-colors shrink-0"
            title="Đóng"
            aria-label="Đóng"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs (Horizontally scrollable on narrow mobile screens) */}
        <div className="flex border-b border-slate-200 bg-white px-4 sm:px-5 gap-4 overflow-x-auto shrink-0">
          <button
            onClick={() => setActiveTab('lookup')}
            className={`py-3 min-h-[44px] text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'lookup'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Search size={13} /> Tra cứu hiệu lực
          </button>
          <button
            onClick={() => setActiveTab('saved')}
            className={`py-3 min-h-[44px] text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              activeTab === 'saved'
                ? 'border-indigo-600 text-indigo-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <BookCheck size={13} /> Danh mục ({savedStandards.length})
          </button>
          {auditTargetDoc && (
            <button
              onClick={() => setActiveTab('audit')}
              className={`py-3 min-h-[44px] text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'audit'
                  ? 'border-emerald-600 text-emerald-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <RefreshCw size={13} /> Rà soát hồ sơ
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scroll-touch p-4 sm:p-5 space-y-4">
          {/* TAB 1: LOOKUP */}
          {activeTab === 'lookup' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLookup()}
                  placeholder="Nhập mã TCVN/QCVN hoặc tên công tác..."
                  className="flex-1 border border-slate-300 rounded-xl px-3.5 py-2.5 text-base sm:text-sm font-medium focus:outline-none focus:border-indigo-500"
                />
                <button
                  onClick={() => handleLookup()}
                  disabled={isSearching || !query.trim()}
                  className="min-h-[44px] px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-1.5 transition-colors shrink-0"
                >
                  {isSearching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  Kiểm tra
                </button>
              </div>

              <div>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Tra cứu nhanh các tiêu chuẩn phổ biến:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_STANDARDS.map((std) => (
                    <button
                      key={std}
                      onClick={() => handleLookup(std)}
                      disabled={isSearching}
                      className="px-2.5 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 text-[11px] font-semibold text-slate-700 transition-colors"
                    >
                      {std}
                    </button>
                  ))}
                </div>
              </div>

              {lookupError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {lookupError}
                </div>
              )}

              {isSearching && (
                <div className="py-10 flex flex-col items-center justify-center text-slate-400">
                  <Loader2 size={28} className="animate-spin mb-2 text-indigo-600" />
                  <p className="text-xs font-bold uppercase tracking-wider">Đang tra cứu dữ liệu tiêu chuẩn hiện hành...</p>
                </div>
              )}

              {!isSearching && lookupResult && (
                <div className="space-y-3">
                  {lookupResult.note && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                      <span className="font-bold text-slate-900">Tổng hợp: </span>
                      {lookupResult.note}
                    </div>
                  )}

                  {lookupResult.standards.map((item, idx) => {
                    const targetCode = item.status === 'REPLACED' && item.replacedBy ? item.replacedBy : item.code;
                    const alreadySaved = savedStandards.some((s) => s.code.toUpperCase() === targetCode.toUpperCase());

                    return (
                      <div key={idx} className="p-4 rounded-xl border border-slate-200 bg-white shadow-sm space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-sm text-slate-900">{item.code}</span>
                              <StatusBadge status={item.status} label={item.statusLabel} />
                              {item.effectiveDate && (
                                <span className="text-[10px] font-mono text-slate-500">
                                  Ban hành/Hiệu lực: {item.effectiveDate}
                                </span>
                              )}
                            </div>
                            <h4 className="text-xs font-bold text-slate-700 mt-1">{item.name}</h4>
                          </div>

                          <button
                            onClick={() => handleSaveFromLookup(item)}
                            disabled={alreadySaved}
                            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 transition-colors ${
                              alreadySaved
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                : 'bg-slate-900 text-white hover:bg-black'
                            }`}
                          >
                            {alreadySaved ? (
                              <>
                                <CheckCircle2 size={12} /> Đã lưu
                              </>
                            ) : (
                              <>
                                <Plus size={12} /> {item.replacedBy ? `Lưu bản mới (${item.replacedBy})` : 'Lưu vào dự án'}
                              </>
                            )}
                          </button>
                        </div>

                        {item.replacedBy && (
                          <div className="p-2 rounded bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-1.5 font-semibold">
                            <ArrowRight size={13} />
                            <span>Khuyến nghị áp dụng bản mới / thay thế: {item.replacedBy}</span>
                          </div>
                        )}

                        <p className="text-xs text-slate-600 leading-relaxed">{item.summary}</p>
                      </div>
                    );
                  })}

                  {lookupSources.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                        Nguồn tham khảo trực tuyến:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {lookupSources.map((src, i) => (
                          <a
                            key={i}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline bg-indigo-50/60 px-2 py-1 rounded border border-indigo-100 max-w-[260px] truncate"
                          >
                            <ExternalLink size={10} className="flex-shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: SAVED STANDARDS */}
          {activeTab === 'saved' && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-100 text-xs text-indigo-900 leading-relaxed">
                Các tiêu chuẩn trong danh mục này sẽ được hệ thống <strong>ưu tiên tự động áp dụng</strong> mỗi khi bạn tạo bảng Spec hoặc Checklist mới.
              </div>

              <form onSubmit={handleAddManualStandard} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                  placeholder="Mã hiệu (vd: TCVN 9340:2012)"
                  className="sm:col-span-4 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-xs font-semibold uppercase focus:outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="Tên / phạm vi áp dụng..."
                  className="sm:col-span-6 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-xs focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 min-h-[44px] bg-slate-900 text-white rounded-xl px-3 py-2 text-xs font-semibold hover:bg-slate-800 flex items-center justify-center gap-1"
                >
                  <Plus size={14} /> Thêm
                </button>
              </form>

              {savedStandards.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">
                  Chưa có tiêu chuẩn nào được lưu. Hãy tra cứu ở tab "Tra cứu hiệu lực" hoặc thêm thủ công ở trên.
                </div>
              ) : (
                <div className="space-y-2">
                  {savedStandards.map((std) => (
                    <div key={std.id} className="p-3 rounded-lg border border-slate-200 bg-white flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-xs text-slate-900">{std.code}</span>
                          <StatusBadge status={std.status} label={std.statusLabel} />
                        </div>
                        <p className="text-xs font-semibold text-slate-700 mt-1">{std.name}</p>
                        {std.note && <p className="text-[11px] text-slate-500 mt-0.5">{std.note}</p>}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          onClick={() => {
                            setActiveTab('lookup');
                            handleLookup(std.code);
                          }}
                          className="p-1.5 rounded text-indigo-600 hover:bg-indigo-50"
                          title="Kiểm tra lại hiệu lực mới nhất"
                        >
                          <RefreshCw size={14} />
                        </button>
                        <button
                          onClick={() => onRemoveStandard(std.id)}
                          className="p-1.5 rounded text-red-500 hover:bg-red-50"
                          title="Xóa khỏi danh mục"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: AUDIT CURRENT DOCUMENT */}
          {activeTab === 'audit' && auditTargetDoc && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase">Hồ sơ đang kiểm tra</p>
                  <p className="text-xs font-black text-slate-800 uppercase">{auditTargetDoc.title}</p>
                </div>
                <button
                  onClick={() => runAudit(auditTargetDoc.id, auditTargetDoc.title, auditTargetDoc.content)}
                  disabled={isAuditing || isUpdatingDoc}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={13} className={isAuditing ? 'animate-spin' : ''} />
                  {currentAudit ? 'Kiểm tra lại' : 'Bắt đầu rà soát'}
                </button>
              </div>

              {auditError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                  {auditError}
                </div>
              )}

              {isAuditing && (
                <div className="py-10 flex flex-col items-center justify-center text-slate-400">
                  <Loader2 size={28} className="animate-spin mb-2 text-emerald-600" />
                  <p className="text-xs font-bold uppercase tracking-wider">Đang đối chiếu TCVN / QCVN trong hồ sơ...</p>
                </div>
              )}

              {!isAuditing && currentAudit && (
                <div className="space-y-4">
                  <div className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    currentAudit.overallStatus === 'UP_TO_DATE'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}>
                    <div>
                      <div className="flex items-center gap-1.5 font-black text-xs uppercase">
                        {currentAudit.overallStatus === 'UP_TO_DATE' ? (
                          <>
                            <CheckCircle2 size={15} className="text-emerald-600" /> Tiêu chuẩn đang cập nhật
                          </>
                        ) : (
                          <>
                            <AlertTriangle size={15} className="text-amber-600" /> Phát hiện tiêu chuẩn cần cập nhật
                          </>
                        )}
                      </div>
                      <p className="text-xs mt-1 leading-relaxed">{currentAudit.summary}</p>
                    </div>

                    <button
                      onClick={handleUpdateDocument}
                      disabled={isUpdatingDoc}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 flex-shrink-0 shadow-sm disabled:opacity-50"
                    >
                      {isUpdatingDoc ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                      {isUpdatingDoc ? 'Đang cập nhật hồ sơ...' : 'Cập nhật hồ sơ theo TCVN mới'}
                    </button>
                  </div>

                  {currentAudit.items.length > 0 && (
                    <div className="overflow-x-auto border border-slate-200 rounded-xl">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 border-b border-slate-200 text-[10px] font-black uppercase text-slate-600">
                            <th className="p-2.5">Mã trong hồ sơ</th>
                            <th className="p-2.5">Tên tiêu chuẩn</th>
                            <th className="p-2.5">Tình trạng</th>
                            <th className="p-2.5">Mã hiện hành / Lưu ý</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentAudit.items.map((it, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="p-2.5 font-bold text-slate-900 whitespace-nowrap">{it.code}</td>
                              <td className="p-2.5 text-slate-700">{it.name}</td>
                              <td className="p-2.5 whitespace-nowrap">
                                <StatusBadge status={it.status} label={it.statusLabel} />
                              </td>
                              <td className="p-2.5 text-slate-600">
                                {it.latestCode && it.latestCode !== it.code && (
                                  <div className="font-bold text-emerald-700 mb-0.5">→ {it.latestCode}</div>
                                )}
                                <div className="text-[11px]">{it.reason}</div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {currentAudit.sources && currentAudit.sources.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                        Nguồn đối chiếu:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {currentAudit.sources.map((src, i) => (
                          <a
                            key={i}
                            href={src.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline bg-indigo-50/60 px-2 py-1 rounded border border-indigo-100 max-w-[260px] truncate"
                          >
                            <ExternalLink size={10} className="flex-shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
