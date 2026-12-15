import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  OperationType,
  db,
  handleFirestoreError,
  writeAuditLog,
} from '../../lib/firebase';
import {
  connectGoogleDrive,
  getConnectedDriveEmail,
  uploadBlobToGoogleDrive,
} from '../../lib/googleDrive';
import {
  deleteCentralFileRecord,
  fetchCentralFileBlob,
} from '../../lib/centralDrive';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { DocumentPreviewModal, PreviewDocumentItem } from './DocumentPreviewModal';
import {
  CentralFile,
  CentralFileCategory,
  Delegate,
  Registration,
  SystemSettings,
} from '../../types';

interface CentralDriveModuleProps {
  centralFiles: CentralFile[];
  delegates: Delegate[];
  registrations: Registration[];
  settings: SystemSettings;
  onReload: () => Promise<void>;
}

const CATEGORY_META: Record<
  CentralFileCategory,
  { label: string; subfolder: string; badgeStyle: string }
> = {
  foto_peserta: {
    label: 'Foto Peserta',
    subfolder: 'Foto Peserta',
    badgeStyle: 'bg-[#087443]/10 text-[#064E35] border-[#087443]/25',
  },
  surat_mandat: {
    label: 'Surat Mandat Resmi',
    subfolder: 'Surat Mandat Resmi',
    badgeStyle: 'bg-[#D9A928]/15 text-[#6B4F08] border-[#D9A928]/35',
  },
  surat_pengesahan: {
    label: 'SP / Surat Pengesahan',
    subfolder: 'SP - Surat Pengesahan',
    badgeStyle: 'bg-blue-50 text-blue-800 border-blue-200',
  },
};

const APPS_SCRIPT_TEMPLATE = `function doGet() {
  return ContentService.createTextOutput(JSON.stringify({
    ok: true,
    service: 'SIK Konfercab XII Drive Bridge'
  })).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var rootName = payload.folderName || 'Drive Pusat SIK Konfercab XII IPNU Majalengka';
    var subName = payload.subfolderName || 'Dokumen Konfercab';

    var rootIter = DriveApp.getFoldersByName(rootName);
    var rootFolder = rootIter.hasNext() ? rootIter.next() : DriveApp.createFolder(rootName);

    var subIter = rootFolder.getFoldersByName(subName);
    var targetFolder = subIter.hasNext() ? subIter.next() : rootFolder.createFolder(subName);

    var bytes = Utilities.base64Decode(payload.dataBase64);
    var blob = Utilities.newBlob(bytes, payload.mimeType, payload.fileName);
    var file = targetFolder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var id = file.getId();
    var isImg = (payload.mimeType || '').indexOf('image/') === 0;
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      id: id,
      webViewLink: file.getUrl(),
      url: isImg ? 'https://drive.google.com/thumbnail?id=' + id + '&sz=w800' : file.getUrl()
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      ok: false,
      error: String(err)
    })).setMimeType(ContentService.MimeType.JSON);
  }
}`;

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isValidAppsScriptUrl(raw: string): boolean {
  if (!raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/')
    );
  } catch {
    return false;
  }
}

export const CentralDriveModule: React.FC<CentralDriveModuleProps> = ({
  centralFiles,
  delegates,
  registrations,
  settings,
  onReload,
}) => {
  const { profile, activeViewRole } = useAuth();
  const { showToast } = useToast();

  const [categoryFilter, setCategoryFilter] = useState<'all' | CentralFileCategory>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');
  const [connectedEmail, setConnectedEmail] = useState<string | null>(() => getConnectedDriveEmail());

  const [showScriptConfig, setShowScriptConfig] = useState(false);
  const [scriptUrlInput, setScriptUrlInput] = useState(settings.centralDriveScriptUrl || '');
  const [savingScriptUrl, setSavingScriptUrl] = useState(false);

  const [previewItem, setPreviewItem] = useState<PreviewDocumentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CentralFile | null>(null);
  const [deletingFile, setDeletingFile] = useState(false);

  const isSuperAdmin = profile?.role === 'super_admin';
  const canAdminDelete = isSuperAdmin && activeViewRole === 'super_admin';
  const hasRealtimeScript = Boolean(settings.centralDriveScriptUrl?.trim());

  const stats = useMemo(() => {
    return {
      total: centralFiles.length,
      foto: centralFiles.filter((f) => f.category === 'foto_peserta').length,
      mandat: centralFiles.filter((f) => f.category === 'surat_mandat').length,
      sp: centralFiles.filter((f) => f.category === 'surat_pengesahan').length,
      synced: centralFiles.filter((f) => f.driveSynced).length,
      unsynced: centralFiles.filter((f) => !f.driveSynced).length,
    };
  }, [centralFiles]);

  const filteredFiles = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return centralFiles.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        f.fileName.toLowerCase().includes(q) ||
        f.organizationName.toLowerCase().includes(q) ||
        (f.delegateName || '').toLowerCase().includes(q) ||
        (f.uploaderEmail || '').toLowerCase().includes(q)
      );
    });
  }, [centralFiles, categoryFilter, searchTerm]);

  const handleSyncAllToGoogleDrive = async () => {
    if (!profile) return;
    const pendingFiles = centralFiles.filter((f) => !f.driveSynced);
    if (pendingFiles.length === 0) {
      showToast('Seluruh berkas di Drive Pusat sudah tersinkron ke Google Drive.', 'info');
      return;
    }

    setSyncingDrive(true);
    setSyncProgress('Menghubungkan ke akun Google Drive Pusat...');
    try {
      const conn = await connectGoogleDrive();
      setConnectedEmail(conn.email);

      let successCount = 0;
      for (let i = 0; i < pendingFiles.length; i++) {
        const file = pendingFiles[i];
        setSyncProgress(`Mengunggah ${i + 1} / ${pendingFiles.length}: ${file.fileName}`);

        const blob = await fetchCentralFileBlob(file.id, file.url).catch(() => null);
        if (!blob) {
          continue;
        }
        const catMeta = CATEGORY_META[file.category];
        const safeOrg = file.organizationName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
        const driveFileName = `${safeOrg}_${file.fileName}`;

        const uploaded = await uploadBlobToGoogleDrive(
          blob,
          driveFileName,
          file.mimeType,
          catMeta?.subfolder || 'Dokumen Konfercab'
        );

        await updateDoc(doc(db, 'central_files', file.id), {
          driveFileId: uploaded.id,
          driveUrl: uploaded.webViewLink,
          url: uploaded.url,
          driveSynced: true,
          updatedAt: serverTimestamp(),
        });

        // Update matching delegate photoUrl or registration document links if they reference old URL
        if (file.category === 'foto_peserta') {
          const matchingDelegates = delegates.filter((d) => d.photoUrl === file.url);
          for (const del of matchingDelegates) {
            await updateDoc(doc(db, 'delegates', del.id), {
              photoUrl: uploaded.url,
              updatedAt: serverTimestamp(),
            });
          }
        } else if (file.category === 'surat_mandat') {
          const matchingRegs = registrations.filter((r) => r.mandatDocUrl === file.url);
          for (const reg of matchingRegs) {
            await updateDoc(doc(db, 'registrations', reg.id), {
              mandatDocUrl: uploaded.url,
              updatedAt: serverTimestamp(),
            });
          }
        } else if (file.category === 'surat_pengesahan') {
          const matchingRegs = registrations.filter((r) => r.rekomendasiDocUrl === file.url);
          for (const reg of matchingRegs) {
            await updateDoc(doc(db, 'registrations', reg.id), {
              rekomendasiDocUrl: uploaded.url,
              updatedAt: serverTimestamp(),
            });
          }
        }

        successCount += 1;
      }

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'SINKRON_GOOGLE_DRIVE_PUSAT',
        targetCollection: 'central_files',
        details: `Menyinkronkan ${successCount} berkas peserta ke Google Drive Pusat (${conn.email || 'Google Drive'}).`,
      });

      showToast(
        `${successCount} berkas berhasil disinkronkan ke folder "Drive Pusat SIK Konfercab XII IPNU Majalengka" di Google Drive.`,
        'success'
      );
      await onReload();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyinkronkan berkas ke Google Drive.',
        'error'
      );
    } finally {
      setSyncingDrive(false);
      setSyncProgress('');
    }
  };

  const handleSaveScriptUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !isSuperAdmin) return;
    const cleaned = scriptUrlInput.trim();
    if (!isValidAppsScriptUrl(cleaned)) {
      showToast(
        'URL harus diawali https://script.google.com/macros/s/ dari Google Apps Script Web App.',
        'error'
      );
      return;
    }

    setSavingScriptUrl(true);
    try {
      await setDoc(doc(db, 'system_settings', 'konfercab_config'), {
        registrationStatus: settings.registrationStatus,
        registrationDeadline: settings.registrationDeadline || '',
        eventDateLabel: settings.eventDateLabel,
        eventLocation: settings.eventLocation,
        themeTitle: settings.themeTitle,
        contactWhatsapp: settings.contactWhatsapp,
        contactEmail: settings.contactEmail,
        centralDriveScriptUrl: cleaned.slice(0, 500),
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      });

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'ATUR_APPS_SCRIPT_DRIVE_PUSAT',
        targetCollection: 'system_settings',
        targetId: 'konfercab_config',
        details: cleaned
          ? 'Mengaktifkan webhook Google Apps Script untuk pengiriman otomatis ke Drive Pusat.'
          : 'Menonaktifkan webhook Google Apps Script Drive Pusat.',
      });

      showToast('Konfigurasi Drive Pusat otomatis berhasil disimpan.', 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'system_settings/konfercab_config');
    } finally {
      setSavingScriptUrl(false);
    }
  };

  const copyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      showToast('Kode Google Apps Script disalin ke clipboard.', 'success');
    } catch {
      showToast('Gagal menyalin otomatis. Silakan blok dan salin kode secara manual.', 'info');
    }
  };

  const handleConfirmDeleteFile = async () => {
    if (!deleteTarget || !profile || !canAdminDelete) return;
    setDeletingFile(true);
    try {
      await deleteCentralFileRecord(deleteTarget, { delegates, registrations });
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'HAPUS_DOKUMEN_DRIVE_PUSAT',
        targetCollection: 'central_files',
        targetId: deleteTarget.id,
        details: `Menghapus dokumen "${deleteTarget.fileName}" milik ${deleteTarget.organizationName} dari Drive Pusat website.`,
      });
      showToast(`Dokumen "${deleteTarget.fileName}" berhasil dihapus dari website.`, 'success');
      if (previewItem?.fileId === deleteTarget.id) {
        setPreviewItem(null);
      }
      setDeleteTarget(null);
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `central_files/${deleteTarget.id}`);
    } finally {
      setDeletingFile(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Total Berkas Masuk', value: stats.total, sub: `${stats.synced} di Google Drive`, icon: FolderOpen },
          { label: 'Foto Peserta', value: stats.foto, sub: 'Terkumpul terpusat', icon: ImageIcon },
          { label: 'Surat Mandat Resmi', value: stats.mandat, sub: 'Persyaratan organisasi', icon: FileText },
          { label: 'SP / Surat Pengesahan', value: stats.sp, sub: 'Persyaratan organisasi', icon: HardDrive },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="bg-white rounded-2xl border border-[#087443]/12 p-5 flex items-start justify-between gap-3"
            >
              <div>
                <p className="text-xs font-semibold text-[#17251F]/60">{card.label}</p>
                <p className="font-display font-extrabold text-3xl text-[#064E35] mt-1.5 tabular-nums">
                  {card.value}
                </p>
                <p className="text-[11px] text-[#17251F]/55 mt-1">{card.sub}</p>
              </div>
              <div className="w-9 h-9 rounded-xl bg-[#087443]/10 text-[#087443] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Central Google Drive Sync Panel */}
      <div className="bg-white rounded-2xl border border-[#087443]/15 p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display font-bold text-lg text-[#064E35]">
                Drive Pusat Berkas Peserta &amp; Dokumen PAC/PK/PR
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold ${
                  hasRealtimeScript
                    ? 'bg-[#087443]/10 text-[#064E35]'
                    : 'bg-[#D9A928]/15 text-[#6B4F08]'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {hasRealtimeScript
                  ? 'Upload Google Drive Real-Time: Aktif'
                  : 'Mode Real-Time: Siap Dikonfigurasi'}
              </span>
              {connectedEmail && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#087443]/10 text-[#064E35] text-[11px] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Terhubung: {connectedEmail}
                </span>
              )}
            </div>
            <p className="text-xs text-[#17251F]/70 leading-relaxed max-w-3xl">
              Seluruh foto peserta, Surat Mandat Resmi, dan SP / Surat Pengesahan yang diunggah
              peserta langsung tampil secara real time di sini untuk Panitia &amp; Admin.
              {hasRealtimeScript
                ? ' Setiap berkas baru otomatis diteruskan secara real time ke folder Google Drive pusat.'
                : ' Aktifkan Mode Otomatis Real-Time di sebelah kanan agar unggahan peserta langsung masuk ke Google Drive, atau gunakan sinkronisasi manual 1 klik.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={syncingDrive}
              onClick={() => void handleSyncAllToGoogleDrive()}
              className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-white border border-[#17251F]/20 text-[#17251F] text-xs font-semibold hover:bg-[#F5F8F6] transition-colors cursor-pointer shadow-xs disabled:opacity-50"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              {syncingDrive
                ? syncProgress || 'Menyinkronkan...'
                : `Sinkronkan ke Google Drive Pusat (${stats.unsynced})`}
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowScriptConfig((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#087443]/25 bg-[#F5F8F6] text-[#064E35] text-xs font-semibold hover:bg-[#EAF3EE] cursor-pointer"
              >
                <Settings2 className="w-4 h-4" />
                Mode Otomatis Real-Time
                {showScriptConfig ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Optional Automatic Apps Script Bridge for Super Admin */}
        {isSuperAdmin && showScriptConfig && (
          <div className="mt-4 pt-4 border-t border-[#087443]/10 space-y-4">
            <div className="rounded-xl bg-[#F5F8F6] border border-[#087443]/15 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#064E35]">
                  Penerusan Otomatis ke Akun Google Drive Pusat (Opsional)
                </p>
                <button
                  type="button"
                  onClick={() => void copyAppsScript()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#087443]/20 text-[11px] font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Salin Kode Apps Script
                </button>
              </div>
              <ol className="list-decimal list-inside text-[11px] text-[#17251F]/75 space-y-1">
                <li>
                  Buka <strong>script.google.com</strong> menggunakan akun pusat{' '}
                  <strong>konfercab.ipnumjl@gmail.com</strong>, lalu buat Project baru.
                </li>
                <li>Tempel kode di bawah ke dalam editor Code.gs, lalu simpan.</li>
                <li>
                  Klik <strong>Deploy &gt; New deployment &gt; Web app</strong>, atur{' '}
                  <em>Execute as: Me</em> dan <em>Who has access: Anyone</em>.
                </li>
                <li>Salin URL Web App (`https://script.google.com/macros/s/.../exec`) ke kolom di bawah.</li>
              </ol>

              <pre className="p-3 rounded-lg bg-[#17251F] text-[#F5F8F6] text-[10px] font-mono overflow-x-auto max-h-40">
                {APPS_SCRIPT_TEMPLATE}
              </pre>

              <form onSubmit={handleSaveScriptUrl} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={scriptUrlInput}
                  onChange={(e) => setScriptUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 px-3.5 py-2 rounded-xl border border-[#17251F]/15 bg-white text-xs focus:outline-none focus:border-[#087443]"
                />
                <button
                  type="submit"
                  disabled={savingScriptUrl}
                  className="px-4 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {savingScriptUrl ? 'Menyimpan...' : 'Simpan URL Apps Script'}
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Filters & Search */}
      <div className="bg-white rounded-2xl border border-[#087443]/12 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: `Semua (${stats.total})` },
            { id: 'foto_peserta', label: `Foto Peserta (${stats.foto})` },
            { id: 'surat_mandat', label: `Surat Mandat (${stats.mandat})` },
            { id: 'surat_pengesahan', label: `SP / Pengesahan (${stats.sp})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id as 'all' | CentralFileCategory)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                categoryFilter === tab.id
                  ? 'bg-[#087443] text-white border-[#087443]'
                  : 'bg-[#F5F8F6] text-[#17251F]/75 border-[#087443]/15 hover:border-[#087443]/40'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#17251F]/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari PAC, peserta, atau berkas..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#17251F]/15 text-xs focus:outline-none focus:border-[#087443]"
            />
          </div>
          <button
            type="button"
            onClick={() => void onReload()}
            title="Muat Ulang Daftar Berkas"
            className="p-2 rounded-xl border border-[#087443]/20 text-[#064E35] hover:bg-[#F5F8F6] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* File Inventory */}
      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        {filteredFiles.length === 0 ? (
          <div className="p-12 text-center">
            <HardDrive className="w-10 h-10 text-[#087443]/40 mx-auto mb-3" />
            <h3 className="font-display font-bold text-base text-[#17251F]">
              Belum Ada Berkas di Drive Pusat
            </h3>
            <p className="text-sm text-[#17251F]/65 mt-1 max-w-md mx-auto">
              Foto peserta, Surat Mandat Resmi, dan SP / Surat Pengesahan yang diunggah oleh PAC,
              Komisariat, atau Ranting akan otomatis terkumpul di sini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-5">
            {filteredFiles.map((file) => {
              const cat = CATEGORY_META[file.category] || CATEGORY_META.surat_mandat;
              const isImage = file.mimeType.startsWith('image/');
              const openFilePreview = () =>
                setPreviewItem({
                  title: file.fileName,
                  subtitle: `${file.organizationName}${file.delegateName ? ` · ${file.delegateName}` : ''} (${cat.label})`,
                  fileId: file.id,
                  url: file.url,
                  driveUrl: file.driveUrl,
                  driveFileId: file.driveFileId,
                  mimeType: file.mimeType,
                  fileName: file.fileName,
                });

              return (
                <div
                  key={file.id}
                  className="rounded-2xl border border-[#087443]/12 bg-[#F5F8F6]/60 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={openFilePreview}
                      title="Lihat pratinjau berkas di website"
                      className="w-14 h-16 rounded-xl bg-white border border-[#087443]/15 overflow-hidden flex items-center justify-center shrink-0 hover:border-[#087443] transition-colors cursor-pointer"
                    >
                      {isImage ? (
                        <img
                          src={file.url}
                          alt={file.fileName}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const fallback = `/api/central-drive/files/${file.id}`;
                            if (e.currentTarget.src !== window.location.origin + fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <FileText className="w-6 h-6 text-[#087443]" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-md border text-[10px] font-semibold ${cat.badgeStyle}`}
                      >
                        {cat.label}
                      </span>
                      <p
                        className="text-xs font-bold text-[#17251F] truncate"
                        title={file.fileName}
                      >
                        {file.fileName}
                      </p>
                      <p className="text-[11px] font-medium text-[#064E35] truncate">
                        {file.organizationName}
                      </p>
                      {file.delegateName && (
                        <p className="text-[11px] text-[#17251F]/70 truncate">
                          Peserta: {file.delegateName}
                        </p>
                      )}
                      <p className="text-[10px] font-mono text-[#17251F]/55 tabular-nums">
                        {formatBytes(file.sizeBytes)} ·{' '}
                        {file.driveSynced ? 'Google Drive Pusat' : 'Cloud Website'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#087443]/10">
                    <span
                      className={`text-[10px] font-semibold truncate ${
                        file.driveSynced ? 'text-[#087443]' : 'text-[#6B4F08]'
                      }`}
                    >
                      {file.driveSynced ? 'Tersinkron Google Drive' : 'Tersimpan di Website'}
                    </span>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={openFilePreview}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#087443] text-white text-[11px] font-semibold hover:bg-[#064E35] transition-colors cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        Lihat
                      </button>
                      <a
                        href={file.driveUrl || file.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Buka di tab baru / Google Drive"
                        className="inline-flex items-center p-1.5 rounded-lg bg-white border border-[#087443]/20 text-[#064E35] hover:bg-[#EAF3EE] transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      {canAdminDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(file)}
                          title="Hapus dokumen ini dari website"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white border border-red-200 text-[11px] font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DocumentPreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Dokumen dari Website"
        description={`Anda yakin ingin menghapus dokumen "${deleteTarget?.fileName || ''}" (${deleteTarget?.organizationName || ''})? Tautan berkas pada data pendaftaran/peserta terkait juga akan dibersihkan.`}
        confirmLabel="Ya, Hapus Dokumen"
        loading={deletingFile}
        onConfirm={() => void handleConfirmDeleteFile()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
