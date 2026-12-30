import React, { useState, useEffect, useRef } from 'react';
import {
  Send,
  Loader2,
  X,
  Plus,
  Trash2,
  FileText,
  Check,
  Search,
  BookOpen,
  Printer,
  Download,
  LayoutPanelLeft,
  Camera,
  Edit2,
  Stamp,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Share2,
  Shield,
  LogOut,
  CloudUpload,
  Upload,
  Building2,
  ImagePlus,
  Bot
} from 'lucide-react';
import * as htmlToImage from 'html-to-image';
import { StandardsModal } from './components/StandardsModal';
import { RobotConsole } from './components/RobotConsole';
import { A4Document, cleanText } from './components/A4Document';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CopyLinkButton } from './components/CopyLinkButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthScreen } from './components/AuthScreen';
import { AccountStatusScreen } from './components/AccountStatusScreen';
import { AdminPanel } from './components/AdminPanel';
import { CameraModal } from './components/CameraModal';
import { ImageLightbox } from './components/ImageLightbox';
import {
  compressImageFile,
  deleteImagesForMessages,
  isMobileCameraPreferred,
  loadImagesForMessages,
  MAX_IMAGES_PER_MESSAGE,
  saveMessageImages,
} from './lib/imageUtils';
import { useAuth } from './contexts/AuthContext';
import { BRAND_NAME, COMPANY_NAME, IS_STANDALONE } from './lib/appConfig';
import {
  importLocalSessionsToFirestore,
  loadUserSessionsWithMessages,
  loadUserStandards
} from './lib/qcFirestore';
import {
  downloadBackupJson,
  loadAllData,
  parseBackupJson,
  qcStorage,
  saveLocalSessions,
  saveLocalStandards
} from './lib/qcStorage';
import {
  DocumentAuditResult,
  GroundingSource,
  QCImageAttachment,
  QCSession,
  SavedStandard,
} from './types/qc';

// --- Configuration ---
const CONSTRUCTION_DATA = {
  materials: ['Bê tông', 'Cốt thép', 'Xi măng', 'Cát', 'Đá', 'Gạch', 'Vữa', 'Gạch ốp lát', 'Sơn', 'Kính', 'Ống nhựa'],
  tasks: ['Trắc đạc', 'Đào đất', 'Cốt thép', 'Ván khuôn', 'Đổ bê tông', 'Xây tường', 'Trát tường', 'Lát nền', 'Sơn bả', 'Điện nước']
};

const generateId = () => Math.random().toString(36).substring(2, 11);
const formatDate = (ts: number) => new Date(ts).toLocaleDateString('vi-VN');
const isDesktopViewport = () => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true);

const dataUrlToFile = async (dataUrl: string, fileName: string): Promise<File> => {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], fileName, { type: 'image/png' });
};

export default function App() {
  const { user, profile, authReady, profileLoading, profileError, isAdmin } = useAuth();

  // Standalone (bán đứt) mode skips central Firebase login & approval completely
  if (IS_STANDALONE) {
    return <Workspace uid="standalone" isAdmin={false} isStandalone={true} />;
  }

  if (!authReady || (user && profileLoading)) {
    return (
      <div className="min-h-[100dvh] bg-slate-200 flex flex-col items-center justify-center p-4 gap-3">
        <Loader2 size={28} className="animate-spin text-slate-800" />
        <p className="text-xs font-semibold text-slate-600">Đang kiểm tra tài khoản...</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  if (profileError || !user.emailVerified || !profile || profile.status !== 'active') {
    return <AccountStatusScreen />;
  }

  return (
    <div key={user.uid} className="contents">
      <Workspace uid={user.uid} isAdmin={isAdmin} isStandalone={false} />
    </div>
  );
}

function Workspace({
  uid,
  isAdmin,
  isStandalone
}: {
  uid: string;
  isAdmin: boolean;
  isStandalone: boolean;
}) {
  const {
    profile,
    effectiveUsedToday,
    remainingToday,
    signOut,
    getIdToken,
    consumeQuota
  } = useAuth();
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [sessions, setSessions] = useState<QCSession[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [hasLocalImport, setHasLocalImport] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isAdminOpen, setIsAdminOpen] = useState(false);

  const [projectName, setProjectName] = useState<string>(() => {
    return localStorage.getItem('qc_project_name') || '';
  });
  const [projectCategory, setProjectCategory] = useState<string>(() => {
    return localStorage.getItem('qc_project_category') || '';
  });
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() => isDesktopViewport());
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => isDesktopViewport());
  const [isCatalogOpen, setIsCatalogOpen] = useState<boolean>(() => isDesktopViewport());
  const [verifyLatestStandards, setVerifyLatestStandards] = useState<boolean>(() => {
    const saved = localStorage.getItem('qc_verify_latest');
    return saved !== null ? saved === 'true' : true;
  });
  const [savedStandards, setSavedStandards] = useState<SavedStandard[]>([]);
  const [standardsModal, setStandardsModal] = useState<{
    isOpen: boolean;
    initialTab: 'lookup' | 'saved' | 'audit';
    initialQuery?: string;
    targetDocId?: string | null;
  }>({ isOpen: false, initialTab: 'lookup', targetDocId: null });

  // --- Modals State ---
  const [modalConfig, setModalConfig] = useState<{
    isOpen: boolean;
    type: 'prompt' | 'confirm' | 'custom_delete' | 'project_form' | 'new_session' | 'notice';
    title: string;
    message?: string;
    defaultValue?: string;
    onConfirm?: (val?: string) => void;
    onAlt?: () => void;
  } | null>(null);
  const [modalInput, setModalInput] = useState('');
  const [projectForm, setProjectForm] = useState({ name: '', category: '' });

  // --- Photo Capture & Upload State ---
  const [pendingImages, setPendingImages] = useState<QCImageAttachment[]>([]);
  const [isProcessingImages, setIsProcessingImages] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isRobotOpen, setIsRobotOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<QCImageAttachment | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Global Ctrl+K / Cmd+K shortcut to open Robot Command Console
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsRobotOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track responsive breakpoint cleanly (desktop >= 1024px)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
      if (e.matches) {
        setIsSidebarOpen(true);
        setIsCatalogOpen(true);
      } else {
        setIsSidebarOpen(false);
        setIsCatalogOpen(false);
      }
    };
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const openPrompt = (title: string, defaultValue: string, onConfirm: (val: string) => void) => {
    setModalInput(defaultValue);
    setModalConfig({ isOpen: true, type: 'prompt', title, defaultValue, onConfirm });
  };

  const openConfirm = (title: string, message: string, onConfirm: () => void) => {
    setModalConfig({ isOpen: true, type: 'confirm', title, message, onConfirm });
  };

  const openNotice = (title: string, message: string) => {
    setModalConfig({ isOpen: true, type: 'notice', title, message });
  };

  // Refs for exporting PNGs
  const pageRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // Load user's sessions & saved standards (Firestore in saas mode, localStorage in standalone mode)
  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      setDataLoading(true);
      try {
        const { sessions: loadedSessions, standards: loadedStandards } = await loadAllData(
          isStandalone,
          uid
        );
        if (!active) return;
        const allMessageIds = loadedSessions.flatMap((s) => s.messages.map((m) => m.id));
        const cachedImages = await loadImagesForMessages(allMessageIds);
        if (!active) return;
        const hydratedSessions = loadedSessions.map((s) => ({
          ...s,
          messages: s.messages.map((m) =>
            cachedImages[m.id] ? { ...m, images: cachedImages[m.id] } : m
          ),
        }));
        setSessions(hydratedSessions);
        setSavedStandards(loadedStandards);
        setCurrentId(hydratedSessions.length > 0 ? hydratedSessions[0].id : null);

        if (!isStandalone) {
          try {
            const legacyRaw = localStorage.getItem('qc_final_v1');
            const legacyList = legacyRaw ? JSON.parse(legacyRaw) : [];
            setHasLocalImport(
              loadedSessions.length === 0 && Array.isArray(legacyList) && legacyList.length > 0
            );
          } catch {
            setHasLocalImport(false);
          }
        }
      } finally {
        if (active) setDataLoading(false);
      }
    };
    void loadAll();
    return () => {
      active = false;
    };
  }, [uid, isStandalone]);

  // Persist local changes automatically in standalone mode
  useEffect(() => {
    if (isStandalone && !dataLoading) {
      saveLocalSessions(sessions);
    }
  }, [isStandalone, dataLoading, sessions]);

  useEffect(() => {
    if (isStandalone && !dataLoading) {
      saveLocalStandards(savedStandards);
    }
  }, [isStandalone, dataLoading, savedStandards]);

  useEffect(() => {
    localStorage.setItem('qc_project_name', projectName);
    localStorage.setItem('qc_project_category', projectCategory);
  }, [projectName, projectCategory]);

  useEffect(() => {
    localStorage.setItem('qc_verify_latest', String(verifyLatestStandards));
  }, [verifyLatestStandards]);

  const handleImportLegacyData = async () => {
    if (isImporting || isStandalone) return;
    setIsImporting(true);
    try {
      const legacySessions = JSON.parse(localStorage.getItem('qc_final_v1') || '[]');
      const legacyStandards = JSON.parse(localStorage.getItem('qc_saved_standards') || '[]');
      const imported = await importLocalSessionsToFirestore(
        uid,
        Array.isArray(legacySessions) ? legacySessions : [],
        Array.isArray(legacyStandards) ? legacyStandards : []
      );
      const [loadedSessions, loadedStandards] = await Promise.all([
        loadUserSessionsWithMessages(uid),
        loadUserStandards(uid)
      ]);
      setSessions(loadedSessions);
      setSavedStandards(loadedStandards);
      setCurrentId(loadedSessions.length > 0 ? loadedSessions[0].id : null);
      setHasLocalImport(false);
      openNotice('Đồng bộ hoàn tất', `Đã tải ${imported} hồ sơ cũ lên tài khoản của bạn.`);
    } catch {
      openNotice('Không thể đồng bộ', 'Vui lòng thử lại sau.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleExportBackup = () => {
    downloadBackupJson(sessions, savedStandards, projectName, projectCategory);
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const backup = parseBackupJson(text);
      setSessions(backup.sessions);
      setSavedStandards(backup.savedStandards);
      if (backup.projectName) setProjectName(backup.projectName);
      if (backup.projectCategory) setProjectCategory(backup.projectCategory);
      setCurrentId(backup.sessions.length > 0 ? backup.sessions[0].id : null);
      openNotice(
        'Khôi phục thành công',
        `Đã nhập ${backup.sessions.length} hồ sơ và ${backup.savedStandards.length} tiêu chuẩn.`
      );
    } catch {
      openNotice('Lỗi nhập dữ liệu', 'File sao lưu JSON không hợp lệ hoặc bị hỏng.');
    }
  };

  const closeMobileDrawers = () => {
    if (!isDesktop) {
      setIsSidebarOpen(false);
      setIsCatalogOpen(false);
    }
  };

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => {
      const next = !prev;
      if (next && !isDesktop) setIsCatalogOpen(false);
      return next;
    });
  };

  const toggleCatalog = () => {
    setIsCatalogOpen((prev) => {
      const next = !prev;
      if (next && !isDesktop) setIsSidebarOpen(false);
      return next;
    });
  };

  const handleNewSession = () => {
    setProjectForm({ name: projectName, category: projectCategory });
    setModalConfig({ isOpen: true, type: 'new_session', title: 'Khởi Tạo Hồ Sơ Mới' });
  };

  const handleDeleteSession = (idToDel: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    openConfirm('Xóa hồ sơ', 'Bạn có chắc chắn muốn xóa hồ sơ này?', () => {
      const target = sessions.find((s) => s.id === idToDel);
      if (target) {
        void deleteImagesForMessages(target.messages.map((m) => m.id));
      }
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== idToDel);
        setCurrentId((curr) => (curr === idToDel ? (next.length > 0 ? next[0].id : null) : curr));
        return next;
      });
      void qcStorage.deleteSession(isStandalone, uid, idToDel);
    });
  };

  const handleDeleteOldSessions = () => {
    setModalConfig({
      isOpen: true,
      type: 'custom_delete',
      title: 'Dọn dẹp hồ sơ',
      message:
        'Bạn có muốn xóa bớt các hồ sơ cũ không?\n\n- Chọn "Xóa tất cả" để dọn sạch danh sách.\n- Chọn "Chỉ xóa hồ sơ trống" để xóa các hồ sơ mặc định.',
      onConfirm: () => {
        const ids = sessions.map((s) => s.id);
        const msgIds = sessions.flatMap((s) => s.messages.map((m) => m.id));
        void deleteImagesForMessages(msgIds);
        setSessions([]);
        setCurrentId(null);
        ids.forEach((id) => {
          void qcStorage.deleteSession(isStandalone, uid, id);
        });
      },
      onAlt: () => {
        const toRemove = sessions
          .filter((s) => s.title === 'HỒ SƠ MỚI' || s.messages.length === 0)
          .map((s) => s.id);
        setSessions((prev) => prev.filter((s) => s.title !== 'HỒ SƠ MỚI' && s.messages.length > 0));
        setCurrentId((curr) => (curr && toRemove.includes(curr) ? null : curr));
        toRemove.forEach((id) => {
          void qcStorage.deleteSession(isStandalone, uid, id);
        });
      }
    });
  };

  const handleEditProjectName = () => {
    const session = sessions.find((s) => s.id === currentId);
    setProjectForm({
      name: session?.projectName !== undefined ? session.projectName : projectName,
      category: session?.projectCategory !== undefined ? session.projectCategory : projectCategory
    });
    setModalConfig({ isOpen: true, type: 'project_form', title: 'Thông tin Dự án & Hạng mục' });
  };

  const toggleStamp = (msgId: string, stampType: string) => {
    if (!currentSession) return;
    const isRemoving = currentSession.stamps?.[msgId] === stampType;
    const nextStamp: 'NONE' | 'CHECKED' | 'APPROVED' = isRemoving
      ? 'NONE'
      : stampType === 'APPROVED'
      ? 'APPROVED'
      : 'CHECKED';

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== currentSession.id) return s;
        const currentStamps = s.stamps || {};
        const newStamps = { ...currentStamps };
        if (isRemoving) {
          delete newStamps[msgId];
        } else {
          newStamps[msgId] = stampType;
        }
        return { ...s, stamps: newStamps };
      })
    );
    void qcStorage.updateStamp(isStandalone, uid, currentSession.id, msgId, nextStamp);
  };

  const exportImage = async (msgId: string, preferShare = false) => {
    const wrapper = pageRefs.current[msgId];
    if (!wrapper) return;

    const innerNodes = Array.from(wrapper.querySelectorAll('.a4-scale-inner')) as HTMLElement[];
    const prevTransforms = innerNodes.map((n) => n.style.transform);

    try {
      setIsLoading(true);
      // Temporarily reset CSS scale transform so PNG captures crisp native A4 pixels on mobile
      innerNodes.forEach((n) => {
        n.style.transform = 'none';
      });

      const pageNodes = Array.from(wrapper.querySelectorAll('.a4-page')) as HTMLElement[];
      const targets = pageNodes.length > 0 ? pageNodes : [wrapper];
      const generatedFiles: { dataUrl: string; fileName: string }[] = [];

      for (let idx = 0; idx < targets.length; idx++) {
        const node = targets[idx];
        const dataUrl = await htmlToImage.toPng(node, {
          quality: 1,
          pixelRatio: 2,
          backgroundColor: '#ffffff',
          width: node.offsetWidth,
          height: node.offsetHeight
        });
        const fileName =
          targets.length > 1 ? `QC-Report-${msgId}-Trang-${idx + 1}.png` : `QC-Report-${msgId}.png`;
        generatedFiles.push({ dataUrl, fileName });
      }

      // Use native Android / iOS Web Share sheet when available & requested
      if (preferShare && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
        const files = await Promise.all(
          generatedFiles.map((f) => dataUrlToFile(f.dataUrl, f.fileName))
        );
        if (navigator.canShare({ files })) {
          await navigator.share({
            files,
            title: currentSession?.title || 'Hồ sơ QA/QC'
          });
          return;
        }
      }

      for (const item of generatedFiles) {
        const link = document.createElement('a');
        link.download = item.fileName;
        link.href = item.dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Export error', err);
        openNotice('Không thể xuất ảnh', 'Vui lòng thử lại hoặc sử dụng nút In / Lưu PDF.');
      }
    } finally {
      innerNodes.forEach((n, i) => {
        n.style.transform = prevTransforms[i];
      });
      setIsLoading(false);
    }
  };

  const handleExportCSV = (content: string, docId: string) => {
    const lines = content.split('\n');
    let csvContent = '\uFEFF';
    let hasTable = false;

    for (const line of lines) {
      const trimmedLine = line.trim();
      if (trimmedLine.startsWith('|')) {
        hasTable = true;
        const cols = trimmedLine.split('|');
        if (cols[0].trim() === '') cols.shift();
        if (cols.length > 0 && cols[cols.length - 1].trim() === '') cols.pop();

        if (cols.every((col) => col.replace(/[-:]/g, '').trim() === '')) {
          continue;
        }

        const csvCols = cols.map((col) => {
          const text = cleanText(col).replace(/"/g, '""');
          return `"${text}"`;
        });

        csvContent += csvCols.join(',') + '\n';
      }
    }

    if (!hasTable) {
      openNotice('Thông báo', 'Không tìm thấy bảng thông số nào trong tài liệu này để xuất CSV.');
      return;
    }

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Spec_Data_${docId}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleEditTitle = () => {
    if (!currentId) return;
    const session = sessions.find((s) => s.id === currentId);
    if (!session) return;

    openPrompt('Nhập tiêu đề mới cho hồ sơ:', session.title, (newTitle) => {
      if (newTitle.trim()) {
        const formatted = newTitle.trim().toUpperCase();
        setSessions((prev) =>
          prev.map((s) => (s.id === currentId ? { ...s, title: formatted } : s))
        );
        void qcStorage.updateSession(isStandalone, uid, currentId, { title: formatted });
      }
    });
  };

  const addCompressedImages = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;

    const remaining = MAX_IMAGES_PER_MESSAGE - pendingImages.length;
    if (remaining <= 0) {
      openNotice(
        'Đã đạt giới hạn ảnh',
        `Mỗi lần gửi đính kèm tối đa ${MAX_IMAGES_PER_MESSAGE} ảnh. Hãy gửi hoặc bỏ bớt ảnh cũ.`
      );
      return;
    }

    const toProcess = files.slice(0, remaining);
    setIsProcessingImages(true);
    const added: QCImageAttachment[] = [];
    let firstErr: string | null = null;

    for (const file of toProcess) {
      try {
        const compressed = await compressImageFile(file);
        added.push(compressed);
      } catch (err: any) {
        if (!firstErr) firstErr = err?.message || 'Không thể xử lý một trong các ảnh đã chọn.';
      }
    }

    setIsProcessingImages(false);
    if (added.length > 0) {
      setPendingImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES_PER_MESSAGE));
    }
    if (firstErr) {
      openNotice('Không thể thêm ảnh', firstErr);
    } else if (files.length > remaining) {
      openNotice(
        'Đã chọn quá số lượng',
        `Chỉ thêm ${remaining} ảnh đầu tiên (tối đa ${MAX_IMAGES_PER_MESSAGE} ảnh mỗi lần gửi).`
      );
    }
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? (Array.from(e.target.files) as File[]) : [];
    e.target.value = '';
    if (files.length > 0) {
      await addCompressedImages(files);
    }
  };

  const handleOpenCamera = () => {
    if (pendingImages.length >= MAX_IMAGES_PER_MESSAGE) {
      openNotice(
        'Đã đạt giới hạn ảnh',
        `Mỗi lần gửi đính kèm tối đa ${MAX_IMAGES_PER_MESSAGE} ảnh.`
      );
      return;
    }
    if (isMobileCameraPreferred()) {
      cameraInputRef.current?.click();
    } else {
      setIsCameraOpen(true);
    }
  };

  const handleCameraCaptured = (image: QCImageAttachment) => {
    setPendingImages((prev) => [...prev, image].slice(0, MAX_IMAGES_PER_MESSAGE));
  };

  const handleRemovePendingImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleSend = async (msg?: string, customTitle?: string) => {
    const attachedImages = msg ? [] : pendingImages;
    const rawText = (msg !== undefined ? msg : input).trim();
    const hasImages = attachedImages.length > 0;
    if ((!rawText && !hasImages) || isLoading || isProcessingImages) return;

    const text =
      rawText ||
      'Phân tích hình ảnh hiện trường/hồ sơ và lập phiếu kiểm tra kỹ thuật theo TCVN/QCVN hiện hành.';

    closeMobileDrawers();

    // Enforce daily quota atomically in Firestore before calling AI API
    setIsLoading(true);
    try {
      const quotaCheck = await consumeQuota();
      if (!quotaCheck.ok) {
        setIsLoading(false);
        openNotice('Đã đạt giới hạn sử dụng', quotaCheck.reason || 'Vui lòng liên hệ Admin.');
        return;
      }
    } catch {
      setIsLoading(false);
      openNotice('Không thể kiểm tra hạn mức', 'Vui lòng thử lại sau ít giây.');
      return;
    }

    let targetId = currentId;
    let targetSession = sessions.find((s) => s.id === targetId);

    let defaultTitle = customTitle || text.toUpperCase();
    if (!customTitle) {
      if (!rawText && hasImages) {
        defaultTitle = 'KIỂM TRA TỪ HÌNH ẢNH';
      } else {
        defaultTitle = defaultTitle.replace(/^LẬP CHECKLIST KIỂM TRA VẬT LIỆU\s+/i, 'KIỂM TRA ');
        defaultTitle = defaultTitle.replace(/^LẬP QUY TRÌNH NGHIỆM THU CÔNG TÁC\s+/i, 'KIỂM TRA ');
        defaultTitle = defaultTitle.replace(/^LẬP CHECKLIST\s+/i, 'KIỂM TRA ');
        defaultTitle = defaultTitle.replace(/^YÊU CẦU LẬP CHECKLIST\s+/i, 'KIỂM TRA ');
      }
    }

    let createdNewSession = false;
    if (!targetSession) {
      const id = generateId();
      const newSession: QCSession = {
        id,
        title: defaultTitle,
        projectName,
        projectCategory,
        messages: [],
        stamps: {},
        updatedAt: Date.now()
      };
      setSessions((prev) => [newSession, ...prev]);
      setCurrentId(id);
      targetId = id;
      targetSession = newSession;
      createdNewSession = true;
    }

    const userMsg = {
      id: generateId(),
      role: 'user' as const,
      content: text,
      ...(hasImages ? { images: attachedImages } : {}),
    };
    const userSeq = targetSession.messages.length;
    const updatedMessages = [...targetSession.messages, userMsg];

    setInput('');
    if (hasImages) {
      setPendingImages([]);
      void saveMessageImages(userMsg.id, attachedImages);
    }

    const isNewTitle = targetSession.title === 'HỒ SƠ MỚI';
    const finalTitle = isNewTitle ? defaultTitle : targetSession.title;

    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetId
          ? {
              ...s,
              messages: updatedMessages,
              title: finalTitle,
              updatedAt: Date.now()
            }
          : s
      )
    );

    if (createdNewSession) {
      await qcStorage.createSession(isStandalone, uid, {
        id: targetId!,
        title: finalTitle,
        projectName,
        projectCategory
      });
    } else if (isNewTitle) {
      void qcStorage.updateSession(isStandalone, uid, targetId!, { title: finalTitle });
    } else {
      void qcStorage.updateSession(isStandalone, uid, targetId!, {});
    }

    // Store text-only summary in Firestore so rules and the 1 MB doc limit are always respected.
    const firestoreUserMsg = hasImages
      ? {
          id: userMsg.id,
          role: userMsg.role,
          content: `${text}\n[Đính kèm ${attachedImages.length} ảnh: ${attachedImages
            .map((i) => i.name)
            .join(', ')}]`,
        }
      : userMsg;
    void qcStorage.createMessage(isStandalone, uid, targetId!, firestoreUserMsg, userSeq);

    try {
      const idToken = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const response = await fetch('/api/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          messages: updatedMessages.map((m) => ({
            role: m.role,
            content: m.content,
            ...(m.images && m.images.length > 0
              ? {
                  images: m.images.map((img) => ({
                    mimeType: img.mimeType,
                    dataUrl: img.dataUrl,
                  })),
                }
              : {}),
          })),
          title: finalTitle,
          verifyLatestStandards,
          customStandards: savedStandards
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.message || 'Lỗi server');
      }

      const botText = data.text || 'Lỗi.';
      const botMsg = {
        id: generateId(),
        role: 'model' as const,
        content: botText,
        sources: Array.isArray(data.sources) ? data.sources : []
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetId ? { ...s, messages: [...updatedMessages, botMsg], updatedAt: Date.now() } : s
        )
      );
      void qcStorage.createMessage(isStandalone, uid, targetId!, botMsg, userSeq + 1);
    } catch (err: any) {
      console.error(err);

      let errorMsg = err.message || 'Đã xảy ra lỗi khi tạo hồ sơ. Vui lòng thử lại sau.';
      if (!navigator.onLine) {
        errorMsg = 'Thiết bị đang ngoại tuyến. Vui lòng kết nối Wi-Fi/4G để tạo hồ sơ QA/QC mới.';
      } else if (errorMsg.includes('429') || errorMsg.includes('Quota exceeded')) {
        errorMsg = 'Đã vượt quá giới hạn lượt sử dụng AI miễn phí (Rate Limit). Vui lòng đợi 1 phút và thử lại.';
      }

      const botMsg = { id: generateId(), role: 'model' as const, content: errorMsg };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetId ? { ...s, messages: [...updatedMessages, botMsg], updatedAt: Date.now() } : s
        )
      );
      void qcStorage.createMessage(isStandalone, uid, targetId!, botMsg, userSeq + 1);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveStandard = (item: Omit<SavedStandard, 'id' | 'updatedAt'>) => {
    const existing = savedStandards.find((s) => s.code.toUpperCase() === item.code.toUpperCase());
    if (existing) {
      const updated = { ...existing, ...item, updatedAt: Date.now() };
      setSavedStandards((prev) => prev.map((s) => (s.id === existing.id ? updated : s)));
      void qcStorage.upsertStandard(isStandalone, uid, { ...updated, isNew: false });
    } else {
      const newStd: SavedStandard = { ...item, id: generateId(), updatedAt: Date.now() };
      setSavedStandards((prev) => [newStd, ...prev]);
      void qcStorage.upsertStandard(isStandalone, uid, { ...newStd, isNew: true });
    }
  };

  const handleRemoveStandard = (id: string) => {
    setSavedStandards((prev) => prev.filter((s) => s.id !== id));
    void qcStorage.deleteStandard(isStandalone, uid, id);
  };

  const handleAuditComplete = (docId: string, audit: DocumentAuditResult) => {
    if (!currentId) return;
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== currentId) return s;
        return {
          ...s,
          messages: s.messages.map((m) => (m.id === docId ? { ...m, standardAudit: audit } : m))
        };
      })
    );
    void qcStorage.updateAudit(isStandalone, uid, currentId, docId, audit);
  };

  const handleApplyDocumentUpdate = (docId: string, newContent: string, sources?: GroundingSource[]) => {
    if (!currentId) return;
    const session = sessions.find((s) => s.id === currentId);
    const existingMsg = session?.messages.find((m) => m.id === docId);
    const updatedAudit: DocumentAuditResult | undefined = existingMsg?.standardAudit
      ? {
          ...existingMsg.standardAudit,
          overallStatus: 'UP_TO_DATE',
          summary: 'Hồ sơ đã được cập nhật theo tiêu chuẩn/quy chuẩn hiện hành mới nhất.'
        }
      : undefined;

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== currentId) return s;
        return {
          ...s,
          updatedAt: Date.now(),
          messages: s.messages.map((m) =>
            m.id === docId
              ? {
                  ...m,
                  content: newContent,
                  sources: sources && sources.length > 0 ? sources : m.sources,
                  standardsUpdatedAt: Date.now(),
                  standardAudit: updatedAudit
                }
              : m
          )
        };
      })
    );
    void qcStorage.updateContentAfterStandards(
      isStandalone,
      uid,
      currentId,
      docId,
      newContent,
      sources && sources.length > 0 ? sources : existingMsg?.sources,
      updatedAudit
    );
  };

  const currentSession = sessions.find((s) => s.id === currentId);
  const displayProjectName =
    currentSession?.projectName !== undefined ? currentSession.projectName : projectName;
  const displayProjectCategory =
    currentSession?.projectCategory !== undefined ? currentSession.projectCategory : projectCategory;
  const canShareFiles =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function';

  return (
    <div className="flex h-[100dvh] w-full bg-slate-200 text-slate-900 overflow-hidden relative">
      <OfflineIndicator />

      {/* Mobile Drawer Backdrop */}
      {!isDesktop && (isSidebarOpen || isCatalogOpen) && (
        <div
          className="no-print fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-[2px] transition-opacity"
          onClick={closeMobileDrawers}
          aria-hidden="true"
        />
      )}

      {/* Left Sidebar: Project & History (Static on Desktop, Slide-over Drawer on Android/iOS) */}
      <aside
        className={`no-print bg-white border-r border-slate-300 flex flex-col pt-safe pb-safe pl-safe transition-transform duration-200 ease-out ${
          isDesktop
            ? `w-64 shrink-0 ${isSidebarOpen ? 'translate-x-0' : '-ml-64'}`
            : `fixed inset-y-0 left-0 z-50 w-[82vw] max-w-[300px] shadow-2xl ${
                isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
              }`
        }`}
      >
        <div className="h-full flex flex-col p-3.5">
          {/* Brand + Mobile Close */}
          <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-slate-200">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/apple-touch-icon.png"
                alt="AI - SPEC"
                className="w-8 h-8 rounded-lg border border-slate-200 shrink-0"
              />
              <span className="font-display font-bold text-sm text-slate-900 truncate">
                {BRAND_NAME}
              </span>
            </div>
            {!isDesktop && (
              <button
                onClick={() => setIsSidebarOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Đóng danh sách hồ sơ"
              >
                <X size={18} />
              </button>
            )}
          </div>

          {/* Project Info */}
          <div className="mb-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-semibold text-slate-500">Thông tin dự án</span>
              <button
                onClick={handleEditProjectName}
                className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-indigo-600 hover:bg-indigo-50"
                title="Sửa thông tin dự án"
                aria-label="Sửa thông tin dự án"
              >
                <Edit2 size={14} />
              </button>
            </div>
            <div className="text-xs font-bold text-slate-900 truncate uppercase mb-0.5" title={displayProjectName}>
              {displayProjectName || 'Chưa có tên dự án'}
            </div>
            <div className="text-xs text-slate-600 truncate uppercase" title={displayProjectCategory}>
              {displayProjectCategory || 'Chưa có hạng mục'}
            </div>
          </div>

          <div className="flex gap-2 mb-3">
            <button
              onClick={() => {
                handleNewSession();
                closeMobileDrawers();
              }}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-1.5 px-3 bg-slate-900 text-white rounded-xl font-semibold text-xs hover:bg-slate-800 active:scale-[0.98] transition"
            >
              <Plus size={15} /> Tạo hồ sơ
            </button>
            <button
              onClick={handleDeleteOldSessions}
              className="min-h-[44px] min-w-[44px] bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 active:scale-[0.98] transition flex items-center justify-center"
              title="Dọn dẹp hồ sơ"
              aria-label="Dọn dẹp hồ sơ"
            >
              <Trash2 size={15} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto scroll-touch space-y-1.5 pr-0.5">
            {sessions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                Chưa có hồ sơ đã lưu
              </div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  onClick={() => {
                    setCurrentId(s.id);
                    closeMobileDrawers();
                  }}
                  className={`w-full group cursor-pointer flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    s.id === currentId
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'text-slate-700 bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="truncate uppercase flex-1 pr-2">{s.title}</div>
                  <button
                    onClick={(e) => handleDeleteSession(s.id, e)}
                    className={`min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg flex-shrink-0 transition-colors ${
                      s.id === currentId
                        ? 'hover:bg-white/15 text-white'
                        : 'hover:bg-red-50 text-red-500'
                    }`}
                    title="Xóa hồ sơ"
                    aria-label={`Xóa ${s.title}`}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Account / Standalone Backup, Install PWA & Copy Link inside drawer/sidebar */}
          <div className="pt-3 mt-2 border-t border-slate-200 space-y-2">
            {isStandalone ? (
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 truncate">
                  <Building2 size={13} className="text-indigo-600 shrink-0" />
                  <span className="truncate">{COMPANY_NAME || 'Bản doanh nghiệp riêng'}</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    onClick={handleExportBackup}
                    className="min-h-[34px] px-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center justify-center gap-1"
                    title="Xuất toàn bộ hồ sơ ra file .json"
                  >
                    <Download size={12} /> Sao lưu
                  </button>
                  <button
                    onClick={() => backupInputRef.current?.click()}
                    className="min-h-[34px] px-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center justify-center gap-1"
                    title="Nhập hồ sơ từ file sao lưu .json"
                  >
                    <Upload size={12} /> Nhập file
                  </button>
                </div>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleImportBackupFile(e)}
                  className="hidden"
                />
              </div>
            ) : (
              <>
                {hasLocalImport && (
                  <button
                    onClick={() => void handleImportLegacyData()}
                    disabled={isImporting}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {isImporting ? <Loader2 size={14} className="animate-spin" /> : <CloudUpload size={14} />}
                    Đồng bộ hồ sơ cũ trên máy
                  </button>
                )}

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800 truncate">
                      {profile?.displayName || profile?.email}
                    </span>
                    <button
                      onClick={() => void signOut()}
                      className="text-[11px] font-semibold text-red-600 hover:underline flex items-center gap-1 shrink-0"
                      title="Đăng xuất"
                    >
                      <LogOut size={12} /> Thoát
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 tabular-nums">
                    <span>Lượt hôm nay</span>
                    <span className="font-bold text-slate-700">
                      {effectiveUsedToday}/{profile?.dailyLimit ?? 0} (còn {remainingToday})
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        remainingToday <= 1 ? 'bg-red-500' : 'bg-emerald-500'
                      }`}
                      style={{
                        width: `${Math.min(
                          100,
                          profile && profile.dailyLimit > 0
                            ? (effectiveUsedToday / profile.dailyLimit) * 100
                            : 0
                        )}%`
                      }}
                    />
                  </div>
                  {isAdmin && (
                    <button
                      onClick={() => {
                        setIsAdminOpen(true);
                        closeMobileDrawers();
                      }}
                      className="w-full min-h-[34px] mt-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 hover:bg-slate-800"
                    >
                      <Shield size={13} /> Trang Quản trị Admin
                    </button>
                  )}
                </div>
              </>
            )}

            <p className="text-[11px] font-semibold text-slate-500">Sao chép đường link mở trên:</p>
            <CopyLinkButton variant="full" />
            <PWAInstallButton fullWidth />
          </div>
        </div>
      </aside>

      {/* Main A4 Workspace */}
      <main className="flex-1 flex flex-col min-w-0 relative bg-slate-200">
        {/* Compact Responsive Top Bar */}
        <header className="no-print bg-white/95 backdrop-blur-md border-b border-slate-200 pt-safe z-30 shrink-0">
          <div className="h-12 sm:h-13 flex items-center justify-between gap-2 px-2 sm:px-4">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
              <button
                onClick={toggleSidebar}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center hover:bg-slate-100 rounded-xl text-slate-700 shrink-0"
                title="Danh sách hồ sơ"
                aria-label="Mở danh sách hồ sơ"
              >
                <LayoutPanelLeft size={19} />
              </button>
              <button
                onClick={handleEditTitle}
                disabled={!currentSession}
                className="flex items-center gap-1.5 min-w-0 text-left group disabled:cursor-default"
                title="Bấm để sửa tiêu đề"
              >
                <h2 className="text-xs font-bold uppercase text-slate-800 truncate">
                  {currentSession ? currentSession.title : BRAND_NAME}
                </h2>
                {currentSession && (
                  <Edit2
                    size={12}
                    className="text-slate-400 shrink-0 hidden sm:inline-block sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                  />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {isAdmin && (
                <button
                  onClick={() => setIsAdminOpen(true)}
                  className="min-h-[38px] px-2.5 flex items-center gap-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 active:scale-[0.98] transition whitespace-nowrap"
                  title="Quản lý khách hàng"
                >
                  <Shield size={14} />
                  <span className="hidden md:inline">Admin</span>
                </button>
              )}
              <CopyLinkButton variant="compact" />
              <button
                onClick={() => setIsRobotOpen(true)}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 sm:px-3 bg-indigo-600 text-white rounded-lg text-xs font-semibold hover:bg-indigo-700 active:scale-[0.98] transition whitespace-nowrap"
                title="Mở Robot lệnh (Ctrl+K)"
                aria-label="Mở Robot lệnh"
              >
                <Bot size={15} />
                <span className="hidden sm:inline">Robot</span>
              </button>
              <button
                onClick={() => setStandardsModal({ isOpen: true, initialTab: 'lookup', targetDocId: null })}
                className="min-h-[38px] flex items-center gap-1.5 px-2.5 sm:px-3 bg-emerald-600 text-white rounded-lg text-xs font-semibold hover:bg-emerald-700 active:scale-[0.98] transition whitespace-nowrap"
                title="Tra cứu và cập nhật TCVN / QCVN"
              >
                <ShieldCheck size={15} />
                <span className="hidden sm:inline">TCVN / QCVN</span>
                {savedStandards.length > 0 && (
                  <span className="text-[11px] opacity-90 tabular-nums">{savedStandards.length}</span>
                )}
              </button>
              <button
                onClick={handlePrint}
                disabled={!currentSession}
                className="min-h-[38px] min-w-[38px] sm:px-3 flex items-center justify-center gap-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-slate-800 active:scale-[0.98] transition disabled:opacity-40 whitespace-nowrap"
                title="In hoặc lưu PDF"
                aria-label="In hoặc lưu PDF"
              >
                <Printer size={15} />
                <span className="hidden sm:inline">In PDF</span>
              </button>
              <button
                onClick={toggleCatalog}
                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl transition-colors shrink-0 ${
                  isCatalogOpen ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-100'
                }`}
                title="Thư viện QC"
                aria-label="Mở thư viện mẫu QC"
              >
                <BookOpen size={19} />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Document Area */}
        <div
          className={`flex-1 overflow-y-auto overflow-x-hidden scroll-touch px-2.5 sm:px-5 pt-3 sm:pt-6 bg-slate-300/60 print:p-0 print:bg-white flex flex-col ${
            currentSession ? 'pb-24 sm:pb-28' : 'pb-6'
          }`}
        >
          {dataLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 size={26} className="animate-spin" />
              <span className="text-xs font-semibold">Đang tải hồ sơ của bạn...</span>
            </div>
          ) : !currentSession ? (
            <div className="flex-1 flex flex-col items-center justify-center px-4">
              <div className="text-center max-w-xs w-full bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                <img
                  src="/apple-touch-icon.png"
                  alt="AI - SPEC"
                  className="w-14 h-14 rounded-2xl mx-auto mb-3 border border-slate-200"
                />
                <h1 className="font-display font-bold text-lg text-slate-900 mb-1">
                  {BRAND_NAME}
                </h1>
                {COMPANY_NAME && (
                  <p className="text-[11px] font-semibold text-indigo-700 mb-1">{COMPANY_NAME}</p>
                )}
                <p className="text-xs text-slate-500 leading-relaxed mb-5">
                  Tạo hồ sơ kiểm tra QA/QC, bảng thông số và biên bản nghiệm thu chuẩn khổ A4 ngay trên điện thoại.
                </p>
                <div className="space-y-2.5">
                  <button
                    onClick={handleNewSession}
                    className="w-full min-h-[46px] px-5 bg-slate-900 text-white rounded-xl font-semibold text-sm hover:bg-slate-800 active:scale-[0.98] transition flex items-center justify-center gap-2"
                  >
                    <Plus size={16} /> Tạo hồ sơ mới
                  </button>
                  <button
                    onClick={() => setIsCatalogOpen(true)}
                    className="w-full min-h-[44px] px-5 bg-slate-100 text-slate-800 rounded-xl font-semibold text-xs hover:bg-slate-200 active:scale-[0.98] transition flex items-center justify-center gap-2 lg:hidden"
                  >
                    <BookOpen size={15} /> Chọn nhanh từ thư viện QC
                  </button>
                  <PWAInstallButton fullWidth />
                  <div className="pt-2 border-t border-slate-100 space-y-1.5 text-left">
                    <p className="text-[11px] font-semibold text-slate-500 text-center">
                      Sao chép đường link mở trên:
                    </p>
                    <CopyLinkButton variant="full" />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-[210mm] mx-auto print:pb-0 w-full">
              {currentSession.messages.length === 0 && !isLoading && (
                <div className="no-print bg-white/90 border border-slate-200 rounded-2xl p-5 mb-4 text-center">
                  <FileText size={32} className="mx-auto mb-2 text-slate-400" />
                  <p className="text-sm font-semibold text-slate-800 mb-1">
                    Hồ sơ đã sẵn sàng
                  </p>
                  <p className="text-xs text-slate-500 mb-4">
                    Nhập yêu cầu ở thanh dưới hoặc chọn mẫu vật liệu / công tác có sẵn.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {['Bê tông', 'Cốt thép', 'Đào đất', 'Xây tường'].map((item) => (
                      <button
                        key={item}
                        onClick={() =>
                          handleSend(`Lập checklist kiểm tra ${item}`, `KIỂM TRA ${item}`)
                        }
                        className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 active:scale-[0.98] transition"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {currentSession.messages.map((m: any) =>
                m.role === 'model' ? (
                  <div key={m.id} className="relative mb-6">
                    <A4Document
                      pageRef={(el: HTMLDivElement | null) => {
                        pageRefs.current[m.id] = el;
                      }}
                      content={m.content}
                      title={currentSession.title}
                      docId={m.id}
                      stamp={currentSession.stamps?.[m.id]}
                      projectName={displayProjectName}
                      projectCategory={displayProjectCategory}
                    />

                    {/* Always-accessible Mobile & Desktop Action Toolbar below each A4 Document */}
                    <div className="no-print mt-2 bg-white border border-slate-300 rounded-xl p-2.5 sm:p-3 shadow-sm space-y-2.5">
                      {/* Standards status + Audit trigger */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs text-slate-600 min-w-0 flex-1">
                          <ShieldCheck
                            size={15}
                            className={`shrink-0 ${
                              m.standardAudit?.overallStatus === 'NEEDS_UPDATE'
                                ? 'text-amber-600'
                                : 'text-emerald-600'
                            }`}
                          />
                          {m.standardsUpdatedAt ? (
                            <span className="font-semibold text-emerald-700 truncate">
                              Đã cập nhật TCVN ({formatDate(m.standardsUpdatedAt)})
                            </span>
                          ) : m.standardAudit ? (
                            <span
                              className={`font-semibold truncate ${
                                m.standardAudit.overallStatus === 'NEEDS_UPDATE'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {m.standardAudit.overallStatus === 'NEEDS_UPDATE'
                                ? 'Có tiêu chuẩn cần cập nhật'
                                : 'Tiêu chuẩn hiện hành'}
                            </span>
                          ) : (
                            <span className="text-slate-500 truncate">
                              Đối chiếu hiệu lực TCVN/QCVN
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() =>
                            setStandardsModal({ isOpen: true, initialTab: 'audit', targetDocId: m.id })
                          }
                          className="min-h-[36px] px-3 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 active:scale-[0.98] transition"
                        >
                          <RefreshCw size={13} /> Rà soát TCVN
                        </button>
                      </div>

                      {Array.isArray(m.sources) && m.sources.length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                          {m.sources.slice(0, 3).map((src: GroundingSource, sIdx: number) => (
                            <a
                              key={sIdx}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-indigo-700 hover:underline max-w-[200px] truncate"
                              title={src.title}
                            >
                              <ExternalLink size={10} className="shrink-0" />
                              <span className="truncate">{src.title}</span>
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Touch-friendly Action Buttons (Export, Share, CSV, Stamps) */}
                      <div className="pt-2 border-t border-slate-100 grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                        <button
                          onClick={() => exportImage(m.id, canShareFiles)}
                          className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-indigo-50 text-slate-800 hover:text-indigo-700 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                        >
                          {canShareFiles ? <Share2 size={14} /> : <Camera size={14} />}
                          <span>{canShareFiles ? 'Chia sẻ ảnh' : 'Lưu ảnh PNG'}</span>
                        </button>
                        <button
                          onClick={() => handleExportCSV(m.content, m.id)}
                          className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-orange-50 text-slate-800 hover:text-orange-700 text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
                        >
                          <Download size={14} />
                          <span>Xuất Excel</span>
                        </button>
                        <button
                          onClick={() => toggleStamp(m.id, 'CHECKED')}
                          className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition ${
                            currentSession.stamps?.[m.id] === 'CHECKED'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-blue-50'
                          }`}
                        >
                          <Check size={14} />
                          <span>Đã kiểm tra</span>
                        </button>
                        <button
                          onClick={() => toggleStamp(m.id, 'APPROVED')}
                          className={`min-h-[40px] px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition ${
                            currentSession.stamps?.[m.id] === 'APPROVED'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-emerald-50'
                          }`}
                        >
                          <Stamp size={14} />
                          <span>Phê duyệt</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="no-print flex flex-col items-end gap-1.5 mb-2.5 px-1">
                    {Array.isArray(m.images) && m.images.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5 max-w-[85%]">
                        {m.images.map((img) => (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => setLightboxImage(img)}
                            className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden border border-slate-300 bg-white shadow-sm hover:opacity-90 active:scale-[0.97] transition"
                            title={`Xem ảnh: ${img.name}`}
                          >
                            <img
                              src={img.dataUrl}
                              alt={img.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="bg-slate-900 text-white px-3.5 py-2 rounded-2xl rounded-tr-sm text-xs font-medium max-w-[85%] whitespace-pre-wrap">
                      {m.content}
                    </div>
                  </div>
                )
              )}

              {isLoading && (
                <div className="no-print w-full bg-white/80 rounded-2xl py-16 flex flex-col items-center justify-center border border-dashed border-slate-400">
                  <Loader2 className="animate-spin text-slate-700 mb-2.5" size={26} />
                  <span className="text-xs font-semibold text-slate-600">
                    Đang xử lý hồ sơ...
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Docked Prompt Input with Camera, Photo Upload, Preview Strip & iOS Safe Area */}
        {currentSession && (
          <div className="no-print fixed lg:absolute bottom-0 left-0 right-0 z-20 px-3 sm:px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-gradient-to-t from-slate-200 via-slate-200/95 to-transparent pointer-events-none">
            <div className="max-w-lg mx-auto space-y-2 pointer-events-auto">
              {/* Hidden native camera & gallery pickers */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handleImageFileChange}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleImageFileChange}
              />

              {/* Attached Photos Preview Strip */}
              {(pendingImages.length > 0 || isProcessingImages) && (
                <div className="bg-white/95 backdrop-blur border border-slate-300 rounded-2xl p-2 shadow-md">
                  <div className="flex items-center justify-between px-1 mb-1.5">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Ảnh đính kèm ({pendingImages.length}/{MAX_IMAGES_PER_MESSAGE})
                    </span>
                    {isProcessingImages && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700">
                        <Loader2 size={12} className="animate-spin" /> Đang nén ảnh...
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 overflow-x-auto scroll-touch pb-0.5">
                    {pendingImages.map((img) => (
                      <div key={img.id} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => setLightboxImage(img)}
                          className="w-16 h-16 rounded-xl overflow-hidden border border-slate-300 block bg-slate-100"
                          title="Nhấn để xem ảnh"
                        >
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="w-full h-full object-cover"
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemovePendingImage(img.id)}
                          className="absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full bg-slate-900 text-white border border-white flex items-center justify-center shadow hover:bg-red-600 active:scale-[0.92] transition"
                          aria-label={`Bỏ ảnh ${img.name}`}
                        >
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Input Row */}
              <div className="bg-white border border-slate-300 rounded-2xl p-1.5 flex items-center gap-1 shadow-lg">
                <button
                  type="button"
                  onClick={handleOpenCamera}
                  disabled={isLoading || isProcessingImages}
                  className="min-h-[42px] min-w-[40px] rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center active:scale-[0.95] transition disabled:opacity-40 shrink-0"
                  title="Chụp ảnh"
                  aria-label="Chụp ảnh"
                >
                  <Camera size={19} />
                </button>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={isLoading || isProcessingImages}
                  className="min-h-[42px] min-w-[40px] rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center active:scale-[0.95] transition disabled:opacity-40 shrink-0"
                  title="Tải ảnh lên"
                  aria-label="Tải ảnh lên"
                >
                  <ImagePlus size={19} />
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                  placeholder={
                    pendingImages.length > 0
                      ? 'Mô tả thêm (hoặc gửi ngay)...'
                      : 'Yêu cầu lập checklist...'
                  }
                  className="flex-1 min-w-0 border-none focus:ring-0 text-base sm:text-sm font-medium px-2 py-2 outline-none bg-transparent text-slate-900 placeholder:text-slate-400"
                />
                <button
                  onClick={() => handleSend()}
                  disabled={isLoading || isProcessingImages || (!input.trim() && pendingImages.length === 0)}
                  className="min-h-[42px] min-w-[42px] bg-slate-900 text-white rounded-xl flex items-center justify-center hover:bg-slate-800 active:scale-[0.96] transition disabled:opacity-40 shrink-0"
                  aria-label="Gửi yêu cầu"
                >
                  <Send size={17} />
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Right Sidebar: QC Template Library (Static on Desktop, Slide-over Drawer on Android/iOS) */}
      <aside
        className={`no-print bg-white border-l border-slate-300 flex flex-col pt-safe pb-safe pr-safe transition-transform duration-200 ease-out ${
          isDesktop
            ? `w-64 shrink-0 ${isCatalogOpen ? 'translate-x-0' : '-mr-64'}`
            : `fixed inset-y-0 right-0 z-50 w-[82vw] max-w-[300px] shadow-2xl ${
                isCatalogOpen ? 'translate-x-0' : 'translate-x-full'
              }`
        }`}
      >
        <div className="h-full flex flex-col p-4 overflow-y-auto scroll-touch space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-2">
            <h3 className="font-display text-sm font-bold text-slate-900">Thư viện QC</h3>
            {!isDesktop && (
              <button
                onClick={() => setIsCatalogOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Đóng thư viện QC"
              >
                <X size={18} />
              </button>
            )}
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-800">Tiêu chuẩn & Quy chuẩn</span>
              <ShieldCheck size={15} className="text-emerald-600" />
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={verifyLatestStandards}
                onChange={(e) => setVerifyLatestStandards(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500 shrink-0"
              />
              <span className="text-xs font-medium text-slate-700 leading-snug">
                Tự động đối chiếu TCVN / QCVN hiện hành khi lập hồ sơ
              </span>
            </label>
            <button
              onClick={() => {
                setStandardsModal({ isOpen: true, initialTab: 'lookup', targetDocId: null });
                closeMobileDrawers();
              }}
              className="w-full min-h-[42px] px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition"
            >
              <Search size={14} /> Tra cứu & Cập nhật
            </button>
          </div>

          <div className="space-y-4 pb-6">
            <div>
              <p className="text-xs font-bold text-slate-500 mb-2">Vật liệu</p>
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                {CONSTRUCTION_DATA.materials.map((m) => (
                  <button
                    key={m}
                    onClick={() => handleSend(`Lập checklist kiểm tra vật liệu ${m}`, `KIỂM TRA ${m}`)}
                    className="min-h-[42px] text-left px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 truncate active:scale-[0.98] transition"
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 mb-2">Công tác thi công</p>
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                {CONSTRUCTION_DATA.tasks.map((t) => (
                  <button
                    key={t}
                    onClick={() => handleSend(`Lập quy trình nghiệm thu công tác ${t}`, `KIỂM TRA ${t}`)}
                    className="min-h-[42px] text-left px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-xs font-semibold text-slate-700 truncate active:scale-[0.98] transition"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Bottom-Sheet Modal on Mobile / Centered Modal on Desktop */}
      {modalConfig?.isOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setModalConfig(null)}
        >
          <div
            className="bg-white rounded-t-3xl sm:rounded-2xl shadow-2xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] w-full sm:max-w-sm border-t sm:border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mb-3 sm:hidden" />
            <h3 className="font-display font-bold text-base text-slate-900 mb-2">{modalConfig.title}</h3>
            {modalConfig.message && (
              <p className="text-slate-600 text-sm mb-4 whitespace-pre-wrap leading-relaxed">
                {modalConfig.message}
              </p>
            )}

            {modalConfig.type === 'prompt' && (
              <input
                autoFocus
                type="text"
                className="w-full border border-slate-300 rounded-xl p-3 mb-5 text-base sm:text-sm font-medium focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200 transition"
                value={modalInput}
                onChange={(e) => setModalInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && modalConfig.onConfirm) {
                    modalConfig.onConfirm(modalInput);
                    setModalConfig(null);
                  }
                }}
              />
            )}

            {(modalConfig.type === 'project_form' || modalConfig.type === 'new_session') && (
              <div className="flex flex-col gap-3 mb-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Tên dự án</label>
                  <input
                    autoFocus
                    type="text"
                    placeholder="Ví dụ: Chung cư Sunrise..."
                    className="w-full border border-slate-300 rounded-xl p-3 text-base sm:text-sm font-medium focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200 transition uppercase"
                    value={projectForm.name}
                    onChange={(e) => setProjectForm((prev) => ({ ...prev, name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Hạng mục</label>
                  <input
                    type="text"
                    placeholder="Ví dụ: Phần thô tầng hầm..."
                    className="w-full border border-slate-300 rounded-xl p-3 text-base sm:text-sm font-medium focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200 transition uppercase"
                    value={projectForm.category}
                    onChange={(e) => setProjectForm((prev) => ({ ...prev, category: e.target.value }))}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
              {modalConfig.type !== 'notice' && (
                <button
                  onClick={() => setModalConfig(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 font-semibold text-xs transition"
                >
                  Hủy
                </button>
              )}

              {modalConfig.type === 'custom_delete' && (
                <button
                  onClick={() => {
                    if (modalConfig.onAlt) modalConfig.onAlt();
                    setModalConfig(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-amber-100 text-amber-800 hover:bg-amber-200 font-semibold text-xs transition"
                >
                  Chỉ xóa hồ sơ trống
                </button>
              )}

              <button
                onClick={() => {
                  if (modalConfig.type === 'notice') {
                    setModalConfig(null);
                  } else if (modalConfig.type === 'new_session') {
                    const finalProjName = projectForm.name.trim().toUpperCase();
                    const finalProjCat = projectForm.category.trim().toUpperCase();
                    const id = generateId();
                    const newSession: QCSession = {
                      id,
                      title: 'HỒ SƠ MỚI',
                      projectName: finalProjName,
                      projectCategory: finalProjCat,
                      messages: [],
                      stamps: {},
                      updatedAt: Date.now()
                    };
                    setSessions((prev) => [newSession, ...prev]);
                    setCurrentId(id);
                    setProjectName(finalProjName);
                    setProjectCategory(finalProjCat);
                    setModalConfig(null);
                    void qcStorage.createSession(isStandalone, uid, {
                      id,
                      title: 'HỒ SƠ MỚI',
                      projectName: finalProjName,
                      projectCategory: finalProjCat
                    });
                  } else if (modalConfig.type === 'project_form') {
                    const finalProjName = projectForm.name.trim().toUpperCase();
                    const finalProjCat = projectForm.category.trim().toUpperCase();

                    if (currentId) {
                      setSessions((prev) =>
                        prev.map((s) =>
                          s.id === currentId
                            ? { ...s, projectName: finalProjName, projectCategory: finalProjCat }
                            : s
                        )
                      );
                      void qcStorage.updateSession(isStandalone, uid, currentId, {
                        projectName: finalProjName,
                        projectCategory: finalProjCat
                      });
                    }

                    setProjectName(finalProjName);
                    setProjectCategory(finalProjCat);
                    setModalConfig(null);
                  } else if (modalConfig.onConfirm) {
                    modalConfig.onConfirm(modalInput);
                    setModalConfig(null);
                  }
                }}
                className={`min-h-[44px] px-4 rounded-xl font-semibold text-xs transition text-white ${
                  modalConfig.type === 'prompt' ||
                  modalConfig.type === 'project_form' ||
                  modalConfig.type === 'new_session' ||
                  modalConfig.type === 'notice'
                    ? 'bg-slate-900 hover:bg-slate-800'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {modalConfig.type === 'notice'
                  ? 'Đóng'
                  : modalConfig.type === 'prompt' || modalConfig.type === 'project_form'
                  ? 'Lưu thông tin'
                  : modalConfig.type === 'new_session'
                  ? 'Tạo hồ sơ'
                  : 'Xóa tất cả'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standards Modal */}
      <StandardsModal
        isOpen={standardsModal.isOpen}
        initialTab={standardsModal.initialTab}
        initialQuery={standardsModal.initialQuery}
        onClose={() => setStandardsModal((prev) => ({ ...prev, isOpen: false }))}
        savedStandards={savedStandards}
        onSaveStandard={handleSaveStandard}
        onRemoveStandard={handleRemoveStandard}
        auditTargetDoc={(() => {
          if (!standardsModal.targetDocId || !currentSession) return null;
          const targetMsg = currentSession.messages.find((msg: any) => msg.id === standardsModal.targetDocId);
          if (!targetMsg) return null;
          return {
            id: targetMsg.id,
            title: currentSession.title,
            content: targetMsg.content,
            audit: targetMsg.standardAudit
          };
        })()}
        onAuditComplete={handleAuditComplete}
        onApplyDocumentUpdate={handleApplyDocumentUpdate}
      />

      {/* Admin Management Panel (Strictly visible to verified admins) */}
      {isAdmin && (
        <AdminPanel isOpen={isAdminOpen} onClose={() => setIsAdminOpen(false)} />
      )}

      {/* Live Camera Capture Modal (Desktop / Fallback) */}
      <CameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCapture={handleCameraCaptured}
        onFallbackFilePicker={() => galleryInputRef.current?.click()}
      />

      {/* Robot Command Console (Interactive Slash Commands + /api/bot) */}
      <RobotConsole
        isOpen={isRobotOpen}
        onClose={() => setIsRobotOpen(false)}
        sessions={sessions}
        currentSession={currentSession || null}
        savedStandards={savedStandards}
        getIdToken={getIdToken}
        consumeQuota={consumeQuota}
        onCreateSession={(customTitle) => {
          const id = generateId();
          const finalTitle = (customTitle || 'HỒ SƠ MỚI').trim().toUpperCase().slice(0, 200);
          const newSession: QCSession = {
            id,
            title: finalTitle,
            projectName,
            projectCategory,
            messages: [],
            stamps: {},
            updatedAt: Date.now(),
          };
          setSessions((prev) => [newSession, ...prev]);
          setCurrentId(id);
          void qcStorage.createSession(isStandalone, uid, {
            id,
            title: finalTitle,
            projectName,
            projectCategory,
          });
          return id;
        }}
        onSelectSession={(id) => setCurrentId(id)}
        onUpdateProject={(nextName, nextCategory) => {
          setProjectName(nextName);
          setProjectCategory(nextCategory);
          if (currentId) {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === currentId
                  ? { ...s, projectName: nextName, projectCategory: nextCategory }
                  : s
              )
            );
            void qcStorage.updateSession(isStandalone, uid, currentId, {
              projectName: nextName,
              projectCategory: nextCategory,
            });
          }
        }}
        onStampLatest={(stamp) => {
          if (!currentSession) return false;
          const latest = [...currentSession.messages].reverse().find((m) => m.role === 'model');
          if (!latest) return false;
          setSessions((prev) =>
            prev.map((s) => {
              if (s.id !== currentSession.id) return s;
              const nextStamps = { ...(s.stamps || {}) };
              if (stamp === 'NONE') delete nextStamps[latest.id];
              else nextStamps[latest.id] = stamp;
              return { ...s, stamps: nextStamps };
            })
          );
          void qcStorage.updateStamp(isStandalone, uid, currentSession.id, latest.id, stamp);
          return true;
        }}
        onExportLatestCsv={() => {
          if (!currentSession) return false;
          const latest = [...currentSession.messages].reverse().find((m) => m.role === 'model');
          if (!latest) return false;
          handleExportCSV(latest.content, latest.id);
          return true;
        }}
        onPrint={handlePrint}
        onInsertDocument={(docTitle, content, sources) => {
          const safeTitle = (docTitle || 'HỒ SƠ TỪ ROBOT').trim().toUpperCase().slice(0, 200);
          let targetId = currentId;
          let targetSession = sessions.find((s) => s.id === targetId);
          let created = false;
          if (!targetSession) {
            const newId = generateId();
            targetSession = {
              id: newId,
              title: safeTitle,
              projectName,
              projectCategory,
              messages: [],
              stamps: {},
              updatedAt: Date.now(),
            };
            targetId = newId;
            created = true;
          }
          const botMsg = {
            id: generateId(),
            role: 'model' as const,
            content,
            sources: Array.isArray(sources) ? sources : [],
          };
          const seq = targetSession.messages.length;
          const updatedTitle =
            targetSession.title === 'HỒ SƠ MỚI' ? safeTitle : targetSession.title;

          if (created) {
            setSessions((prev) => [{ ...targetSession!, messages: [botMsg] }, ...prev]);
            setCurrentId(targetId);
            void qcStorage
              .createSession(isStandalone, uid, {
                id: targetId!,
                title: updatedTitle,
                projectName,
                projectCategory,
              })
              .then(() => qcStorage.createMessage(isStandalone, uid, targetId!, botMsg, seq));
          } else {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetId
                  ? {
                      ...s,
                      title: updatedTitle,
                      messages: [...s.messages, botMsg],
                      updatedAt: Date.now(),
                    }
                  : s
              )
            );
            if (updatedTitle !== targetSession.title) {
              void qcStorage.updateSession(isStandalone, uid, targetId!, { title: updatedTitle });
            }
            void qcStorage.createMessage(isStandalone, uid, targetId!, botMsg, seq);
          }
        }}
        onSaveStandard={handleSaveStandard}
        onApplyAudit={handleAuditComplete}
      />

      {/* Full-screen Image Lightbox */}
      <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />
    </div>
  );
}
