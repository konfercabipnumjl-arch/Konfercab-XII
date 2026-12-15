import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import {
  extractDriveFileId,
  fetchCentralFileBlob,
  resolveFileIdFromUrl,
} from '../../lib/centralDrive';

export interface PreviewDocumentItem {
  title: string;
  subtitle?: string;
  fileId?: string;
  url: string;
  driveUrl?: string;
  driveFileId?: string;
  mimeType?: string;
  fileName?: string;
}

interface DocumentPreviewModalProps {
  item: PreviewDocumentItem | null;
  onClose: () => void;
}

export const DocumentPreviewModal: React.FC<DocumentPreviewModalProps> = ({
  item,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [blobObjectUrl, setBlobObjectUrl] = useState<string | null>(null);
  const [resolvedMime, setResolvedMime] = useState<string>('');
  const [fallbackPreviewUrl, setFallbackPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!item) {
      setBlobObjectUrl(null);
      setResolvedMime('');
      setFallbackPreviewUrl(null);
      setErrorMsg(null);
      return;
    }

    let cancelled = false;
    let createdObjectUrl: string | null = null;

    const loadPreview = async () => {
      setLoading(true);
      setErrorMsg(null);
      setBlobObjectUrl(null);
      setFallbackPreviewUrl(null);

      const fileId = item.fileId || resolveFileIdFromUrl(item.url) || undefined;
      const driveId =
        item.driveFileId ||
        extractDriveFileId(item.driveUrl) ||
        extractDriveFileId(item.url) ||
        undefined;

      const likelyImage =
        Boolean(item.mimeType?.startsWith('image/')) ||
        /\.(jpg|jpeg|png|webp)(\?|$)/i.test(item.fileName || item.title) ||
        item.url.includes('drive.google.com/thumbnail');

      try {
        const blob = await fetchCentralFileBlob(fileId, item.url);
        if (cancelled) return;
        createdObjectUrl = URL.createObjectURL(blob);
        setBlobObjectUrl(createdObjectUrl);
        setResolvedMime(blob.type || item.mimeType || (likelyImage ? 'image/jpeg' : 'application/pdf'));
      } catch {
        if (cancelled) return;
        if (driveId) {
          if (likelyImage) {
            setFallbackPreviewUrl(`/api/central-drive/drive-thumb/${encodeURIComponent(driveId)}`);
            setResolvedMime(item.mimeType || 'image/jpeg');
          } else {
            setFallbackPreviewUrl(`https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`);
            setResolvedMime('application/pdf');
          }
        } else if (item.url.startsWith('/') || item.url.startsWith('http')) {
          setFallbackPreviewUrl(item.url);
          setResolvedMime(item.mimeType || (likelyImage ? 'image/jpeg' : 'application/pdf'));
        } else {
          setErrorMsg('Berkas belum tersedia untuk ditampilkan di pratinjau website.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [item, onClose]);

  if (!item) return null;

  const activeSrc = blobObjectUrl || fallbackPreviewUrl || '';
  const isImagePreview = resolvedMime.startsWith('image/');
  const externalHref = item.driveUrl || item.url;
  const downloadFileName = item.fileName || item.title.replace(/[^a-zA-Z0-9._-]/g, '_');

  return (
    <div
      className="fixed inset-0 z-50 bg-[#17251F]/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl border border-[#087443]/20 max-w-4xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#087443]/12 flex items-center justify-between gap-3 bg-[#F5F8F6]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#087443]/10 text-[#087443] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-sm sm:text-base text-[#064E35] truncate">
                {item.title}
              </h3>
              {item.subtitle && (
                <p className="text-xs text-[#17251F]/65 truncate">{item.subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {blobObjectUrl && (
              <a
                href={blobObjectUrl}
                download={downloadFileName}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Unduh</span>
              </a>
            )}
            {externalHref && (
              <a
                href={externalHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#087443]/20 text-xs font-semibold text-[#064E35] hover:bg-[#EAF3EE] transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tab Baru</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pratinjau dokumen"
              className="p-2 rounded-lg text-[#17251F]/60 hover:text-[#17251F] hover:bg-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5 bg-[#EAF3EE]/40 flex flex-col items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="py-16 flex flex-col items-center gap-3 text-[#064E35]">
              <Loader2 className="w-8 h-8 animate-spin" />
              <p className="text-xs font-semibold">Memuat dokumen langsung di website...</p>
            </div>
          ) : errorMsg || !activeSrc ? (
            <div className="py-12 text-center space-y-3 max-w-md">
              <FileText className="w-10 h-10 text-[#087443]/40 mx-auto" />
              <p className="text-sm font-semibold text-[#17251F]">
                {errorMsg || 'Pratinjau dokumen tidak dapat ditampilkan langsung.'}
              </p>
              {externalHref && (
                <a
                  href={externalHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35]"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Dokumen di Tab Baru
                </a>
              )}
            </div>
          ) : isImagePreview ? (
            <img
              src={activeSrc}
              alt={item.title}
              referrerPolicy="no-referrer"
              className="max-h-[72vh] w-auto max-w-full rounded-xl border border-[#087443]/15 bg-white object-contain shadow-sm"
            />
          ) : (
            <iframe
              src={activeSrc}
              title={item.title}
              className="w-full h-[72vh] rounded-xl border border-[#087443]/15 bg-white shadow-sm"
            />
          )}
        </div>
      </div>
    </div>
  );
};
