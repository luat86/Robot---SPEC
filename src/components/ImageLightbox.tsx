import React, { useEffect } from 'react';
import { Download, X } from 'lucide-react';
import { QCImageAttachment } from '../types/qc';

interface ImageLightboxProps {
  image: QCImageAttachment | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ image, onClose }) => {
  useEffect(() => {
    if (!image) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [image, onClose]);

  if (!image) return null;

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = image.dataUrl;
    link.download = image.name || 'ai-spec-photo.jpg';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/92 flex flex-col pt-safe pb-safe"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-xs font-medium text-slate-200 truncate">{image.name}</span>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleDownload}
            className="min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 active:scale-[0.96] transition"
          >
            <Download size={15} />
            <span className="hidden sm:inline">Tải xuống</span>
          </button>
          <button
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white active:scale-[0.96] transition"
            aria-label="Đóng xem ảnh"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div
        className="flex-1 min-h-0 flex items-center justify-center p-4"
        onClick={onClose}
      >
        <img
          src={image.dataUrl}
          alt={image.name}
          className="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    </div>
  );
};
