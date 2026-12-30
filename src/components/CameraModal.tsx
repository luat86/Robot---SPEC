import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X, Upload, Loader2, AlertCircle } from 'lucide-react';
import { compressImageFile } from '../lib/imageUtils';
import { QCImageAttachment } from '../types/qc';

interface CameraModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (image: QCImageAttachment) => void;
  onFallbackFilePicker: () => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({
  isOpen,
  onClose,
  onCapture,
  onFallbackFilePicker,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setError(null);
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      stopStream();
      setStarting(true);
      setError(null);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Trình duyệt này không hỗ trợ mở camera trực tiếp. Hãy chọn ảnh từ thiết bị.');
        setStarting(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        if (cancelled) return;
        const name = err?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('Chưa được cấp quyền camera. Vui lòng cho phép quyền camera hoặc chọn ảnh có sẵn.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError('Không tìm thấy thiết bị camera trên máy này. Hãy tải ảnh từ thiết bị.');
        } else {
          setError('Không thể khởi động camera. Bạn có thể chọn ảnh trực tiếp từ thiết bị.');
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSnap = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || capturing) return;

    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Không thể xử lý khung hình camera.');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const blob: Blob | null = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (!blob) throw new Error('Không thể lưu ảnh chụp.');

      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, '-')
        .slice(0, 19);
      const attachment = await compressImageFile(blob, `chup-${stamp}.jpg`);
      onCapture(attachment);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Chụp ảnh thất bại. Vui lòng thử lại.');
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/95 flex flex-col pt-safe pb-safe"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between px-4 py-3 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <Camera size={18} className="text-slate-300" />
          <span className="font-display font-bold text-sm">Chụp ảnh hiện trường / hồ sơ</span>
        </div>
        <button
          onClick={onClose}
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white active:scale-[0.96] transition"
          aria-label="Đóng camera"
        >
          <X size={20} />
        </button>
      </div>

      {/* Viewfinder */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {error ? (
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-6 text-center text-white space-y-4">
            <AlertCircle size={32} className="mx-auto text-amber-400" />
            <p className="text-sm text-slate-200 leading-relaxed">{error}</p>
            <button
              onClick={() => {
                onClose();
                onFallbackFilePicker();
              }}
              className="w-full min-h-[44px] rounded-xl bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 flex items-center justify-center gap-2 active:scale-[0.98] transition"
            >
              <Upload size={16} /> Chọn / Tải ảnh từ thiết bị
            </button>
          </div>
        ) : (
          <div className="relative w-full h-full max-w-2xl flex items-center justify-center rounded-2xl overflow-hidden bg-black border border-slate-800">
            {starting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-300 gap-2 bg-black/70 z-10">
                <Loader2 size={28} className="animate-spin" />
                <span className="text-xs font-medium">Đang mở camera...</span>
              </div>
            )}
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-contain"
            />
          </div>
        )}
      </div>

      {/* Bottom Shutter Bar */}
      {!error && (
        <div
          className="px-6 py-4 flex items-center justify-center gap-8 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              onClose();
              onFallbackFilePicker();
            }}
            className="min-h-[48px] min-w-[48px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center active:scale-[0.95] transition"
            title="Chọn ảnh từ thiết bị"
            aria-label="Chọn ảnh từ thiết bị"
          >
            <Upload size={20} />
          </button>

          <button
            onClick={handleSnap}
            disabled={starting || capturing}
            className="w-[70px] h-[70px] rounded-full bg-white border-4 border-slate-400 flex items-center justify-center shadow-lg hover:bg-slate-100 active:scale-[0.93] transition disabled:opacity-50"
            title="Chụp ảnh"
            aria-label="Chụp ảnh"
          >
            {capturing ? (
              <Loader2 size={24} className="animate-spin text-slate-900" />
            ) : (
              <div className="w-[54px] h-[54px] rounded-full bg-slate-900" />
            )}
          </button>

          <button
            onClick={() =>
              setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
            }
            disabled={starting}
            className="min-h-[48px] min-w-[48px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center active:scale-[0.95] transition disabled:opacity-50"
            title="Đổi camera trước/sau"
            aria-label="Đổi camera trước/sau"
          >
            <RefreshCw size={20} />
          </button>
        </div>
      )}
    </div>
  );
};
