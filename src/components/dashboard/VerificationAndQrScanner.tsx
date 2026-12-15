import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  QrCode,
  ScanLine,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  OperationType,
  createSafeId,
  db,
  handleFirestoreError,
  writeAuditLog,
} from '../../lib/firebase';
import { exportAttendanceToExcel } from '../../lib/exportUtils';
import { extractDriveFileId, resolveFileIdFromUrl } from '../../lib/centralDrive';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { DocumentPreviewModal, PreviewDocumentItem } from './DocumentPreviewModal';
import {
  AgendaItem,
  AttendanceRecord,
  CentralFile,
  Delegate,
  Registration,
} from '../../types';

interface VerificationAndQrScannerProps {
  mode: 'verification' | 'qr_scanner' | 'attendance';
  delegates: Delegate[];
  registrations: Registration[];
  agendas: AgendaItem[];
  attendance: AttendanceRecord[];
  centralFiles?: CentralFile[];
  onReload: () => Promise<void>;
}

export const VerificationAndQrScanner: React.FC<VerificationAndQrScannerProps> = ({
  mode,
  delegates,
  registrations,
  agendas,
  attendance,
  centralFiles = [],
  onReload,
}) => {
  const { profile, activeViewRole } = useAuth();
  const { showToast } = useToast();
  const isStaffWrite = activeViewRole === 'super_admin' || activeViewRole === 'panitia';

  // Verification State
  const [selectedDelegate, setSelectedDelegate] = useState<Delegate | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewDocumentItem | null>(null);
  const [checkMandat, setCheckMandat] = useState(true);
  const [checkRekom, setCheckRekom] = useState(true);
  const [checkBiodata, setCheckBiodata] = useState(true);
  const [verifyNote, setVerifyNote] = useState('');
  const [processingVerify, setProcessingVerify] = useState(false);

  const openDocumentPreview = (params: {
    title: string;
    subtitle: string;
    url: string;
    fileName?: string;
  }) => {
    const directFileId = resolveFileIdFromUrl(params.url);
    const directDriveId = extractDriveFileId(params.url);
    const matchedCentral = centralFiles.find(
      (cf) =>
        cf.url === params.url ||
        cf.driveUrl === params.url ||
        (directFileId && cf.id === directFileId) ||
        (directDriveId && cf.driveFileId === directDriveId)
    );

    setPreviewDoc({
      title: params.title,
      subtitle: params.subtitle,
      url: params.url,
      fileId: matchedCentral?.id || directFileId || undefined,
      driveUrl: matchedCentral?.driveUrl || undefined,
      driveFileId: matchedCentral?.driveFileId || directDriveId || undefined,
      mimeType: matchedCentral?.mimeType,
      fileName: matchedCentral?.fileName || params.fileName,
    });
  };

  // QR Scanner State
  const [selectedSessionId, setSelectedSessionId] = useState(
    agendas[0]?.id || 'sesi_pleno_utama'
  );
  const [manualInput, setManualInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [scanResultMsg, setScanResultMsg] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
    delegate?: Delegate;
  } | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [searchAtt, setSearchAtt] = useState('');
  const [deleteAttTarget, setDeleteAttTarget] = useState<AttendanceRecord | null>(null);
  const [deletingAtt, setDeletingAtt] = useState(false);

  const handleDeleteAttendance = async () => {
    if (!deleteAttTarget || !profile) return;
    setDeletingAtt(true);
    try {
      await deleteDoc(doc(db, 'attendance', deleteAttTarget.id));
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'HAPUS_DATA_ABSENSI',
        targetCollection: 'attendance',
        targetId: deleteAttTarget.id,
        details: `Menghapus absensi ${deleteAttTarget.delegateName} (${deleteAttTarget.registrationNumber}) pada sesi ${deleteAttTarget.sessionTitle}.`,
      });
      showToast(`Data absensi ${deleteAttTarget.delegateName} berhasil dihapus.`, 'success');
      setDeleteAttTarget(null);
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `attendance/${deleteAttTarget.id}`);
    } finally {
      setDeletingAtt(false);
    }
  };

  useEffect(() => {
    if (agendas.length > 0 && selectedSessionId === 'sesi_pleno_utama') {
      setSelectedSessionId(agendas[0].id);
    }
  }, [agendas, selectedSessionId]);

  useEffect(() => {
    return () => {
      if (scannerRef.current && scannerRef.current.isScanning) {
        void scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const handleVerifyRegistration = async (
    reg: Registration,
    status: 'in_review' | 'approved' | 'rejected'
  ) => {
    if (!profile) return;
    setProcessingVerify(true);
    try {
      await updateDoc(doc(db, 'registrations', reg.id), {
        status,
        updatedAt: serverTimestamp(),
      });
      const verId = createSafeId('ver');
      await setDoc(doc(db, 'verification', verId), {
        id: verId,
        targetType: 'registration',
        targetId: reg.id,
        targetName: reg.organizationName,
        organizationName: reg.organizationName,
        verifierUid: profile.uid,
        verifierName: profile.displayName,
        decision: status === 'approved' ? 'verified' : status,
        notes: `Status berkas organisasi diperbarui menjadi ${status}.`,
        checklistMandat: Boolean(reg.mandatDocUrl),
        checklistRekomendasi: Boolean(reg.rekomendasiDocUrl),
        checklistBiodata: true,
        createdAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'VERIFIKASI_BERKAS_ORG',
        targetCollection: 'registrations',
        targetId: reg.id,
        details: `Menetapkan status berkas ${reg.organizationName} menjadi ${status}.`,
      });
      showToast(`Status berkas ${reg.organizationName} diperbarui.`, 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `registrations/${reg.id}`);
    } finally {
      setProcessingVerify(false);
    }
  };

  const handleVerifyDelegate = async (
    decision: 'in_review' | 'verified' | 'rejected'
  ) => {
    if (!selectedDelegate || !profile) return;
    setProcessingVerify(true);
    try {
      const regNum =
        selectedDelegate.registrationNumber ||
        `KFC12-${String(delegates.filter((d) => d.verificationStatus === 'verified').length + 1).padStart(3, '0')}`;
      const qrToken = selectedDelegate.qrToken || `SIK-${regNum}-${selectedDelegate.id.slice(-5).toUpperCase()}`;

      await updateDoc(doc(db, 'delegates', selectedDelegate.id), {
        verificationStatus: decision,
        verificationNote: verifyNote.trim().slice(0, 400),
        registrationNumber: decision === 'verified' ? regNum : selectedDelegate.registrationNumber || '',
        qrToken: decision === 'verified' ? qrToken : selectedDelegate.qrToken || '',
        updatedAt: serverTimestamp(),
      });

      const verId = createSafeId('ver');
      await setDoc(doc(db, 'verification', verId), {
        id: verId,
        targetType: 'delegate',
        targetId: selectedDelegate.id,
        targetName: selectedDelegate.fullName,
        organizationName: selectedDelegate.asalPac || selectedDelegate.organizationName,
        verifierUid: profile.uid,
        verifierName: profile.displayName,
        decision,
        notes: verifyNote.trim().slice(0, 500),
        checklistMandat: checkMandat,
        checklistRekomendasi: checkRekom,
        checklistBiodata: checkBiodata,
        createdAt: serverTimestamp(),
      });

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: `VERIFIKASI_DELEGASI_${decision.toUpperCase()}`,
        targetCollection: 'delegates',
        targetId: selectedDelegate.id,
        details: `Verifikasi ${selectedDelegate.fullName}: ${decision}.`,
      });

      showToast(
        decision === 'verified'
          ? `Delegasi ${selectedDelegate.fullName} disetujui & QR Code diterbitkan (${regNum}).`
          : `Status verifikasi ${selectedDelegate.fullName} diperbarui.`,
        'success'
      );
      setSelectedDelegate(null);
      setVerifyNote('');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `delegates/${selectedDelegate.id}`);
    } finally {
      setProcessingVerify(false);
    }
  };

  const processAttendanceToken = async (
    rawCode: string,
    method: 'qr_scan' | 'manual'
  ) => {
    if (!profile) return;
    const cleaned = rawCode.trim();
    if (!cleaned) return;

    let parsedId = cleaned;
    let parsedReg = cleaned;
    try {
      const obj = JSON.parse(cleaned) as { id?: string; reg?: string; token?: string };
      if (obj.id) parsedId = obj.id;
      if (obj.reg) parsedReg = obj.reg;
    } catch {
      // Plain text token / registration number
    }

    const found = delegates.find(
      (d) =>
        d.id === parsedId ||
        d.qrToken?.toLowerCase() === cleaned.toLowerCase() ||
        d.registrationNumber?.toLowerCase() === parsedReg.toLowerCase() ||
        d.registrationNumber?.toLowerCase() === cleaned.toLowerCase()
    );

    if (!found) {
      setScanResultMsg({
        type: 'error',
        text: `Kode "${cleaned}" tidak ditemukan dalam daftar delegasi Konfercab XII.`,
      });
      showToast('QR Code / Nomor Registrasi tidak terdaftar.', 'error');
      return;
    }

    if (found.verificationStatus !== 'verified') {
      setScanResultMsg({
        type: 'warning',
        text: `Delegasi ${found.fullName} belum berstatus Terverifikasi Panitia.`,
        delegate: found,
      });
      showToast('Peserta belum terverifikasi.', 'error');
      return;
    }

    const activeAgenda = agendas.find((a) => a.id === selectedSessionId);
    const safeSessionId = selectedSessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const attendanceId = `${safeSessionId}_${found.id}`;
    const sessionTitle = activeAgenda?.title || 'Sesi Sidang Konfercab XII';

    // Duplicate check
    const existingSnap = await getDoc(doc(db, 'attendance', attendanceId));
    if (existingSnap.exists()) {
      setScanResultMsg({
        type: 'warning',
        text: `Absensi ganda dicegah: ${found.fullName} (${found.registrationNumber}) sudah tercatat hadir pada sesi "${sessionTitle}".`,
        delegate: found,
      });
      showToast('Peserta sudah melakukan absensi pada sesi ini.', 'info');
      return;
    }

    try {
      await setDoc(doc(db, 'attendance', attendanceId), {
        id: attendanceId,
        delegateId: found.id,
        ownerUid: found.ownerUid,
        delegateEmail: found.email,
        delegateName: found.fullName,
        registrationNumber: found.registrationNumber || found.id,
        organizationName: found.asalPac || found.organizationName,
        sessionId: safeSessionId,
        sessionTitle: sessionTitle.slice(0, 180),
        scannedByUid: profile.uid,
        scannedByName: profile.displayName,
        method,
        status: 'hadir',
        scannedAt: serverTimestamp(),
      });

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'ABSENSI_QR_PESERTA',
        targetCollection: 'attendance',
        targetId: attendanceId,
        details: `Mencatat kehadiran ${found.fullName} (${found.registrationNumber}) pada ${sessionTitle}.`,
      });

      setScanResultMsg({
        type: 'success',
        text: `Kehadiran sah tercatat untuk ${found.fullName} (${found.asalPac}) pada ${sessionTitle}.`,
        delegate: found,
      });
      setManualInput('');
      showToast(`Hadir: ${found.fullName}`, 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `attendance/${attendanceId}`);
    }
  };

  const toggleCamera = async () => {
    if (cameraActive) {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
      setCameraActive(false);
      return;
    }

    try {
      setCameraActive(true);
      window.setTimeout(async () => {
        try {
          const scanner = new Html5Qrcode('qr-reader-region');
          scannerRef.current = scanner;
          await scanner.start(
            { facingMode: 'environment' },
            { fps: 10, qrbox: { width: 220, height: 220 } },
            (decodedText) => {
              void processAttendanceToken(decodedText, 'qr_scan');
              void scanner.stop().then(() => setCameraActive(false));
            },
            () => {}
          );
        } catch (camErr) {
          console.warn('Kamera QR gagal dibuka:', camErr);
          setCameraActive(false);
          showToast(
            'Akses kamera tidak tersedia atau ditolak. Gunakan input kode registrasi manual.',
            'info'
          );
        }
      }, 150);
    } catch {
      setCameraActive(false);
    }
  };

  // --- VERIFICATION WORKSPACE ---
  if (mode === 'verification') {
    return (
      <div className="space-y-6">
        {/* Registrations Verification */}
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#17251F]">
              Verifikasi Berkas Organisasi (Surat Mandat & SP / Surat Pengesahan)
            </h2>
            <p className="text-sm text-[#17251F]/65 mt-0.5">
              Periksa kelengkapan Surat Mandat Resmi dan SP / Surat Pengesahan dari setiap PAC, PK,
              dan PR.
            </p>
          </div>

          {registrations.length === 0 ? (
            <p className="text-sm text-[#17251F]/60 py-6 text-center">
              Belum ada pengajuan berkas organisasi masuk.
            </p>
          ) : (
            <div className="divide-y divide-[#087443]/10">
              {registrations.map((reg) => (
                <div
                  key={reg.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-display font-bold text-base text-[#17251F]">
                        {reg.organizationName}
                      </h3>
                      <span className="text-xs font-semibold px-2.5 py-0.5 rounded-lg bg-[#F5F8F6] border border-[#087443]/15 text-[#064E35]">
                        {reg.status}
                      </span>
                    </div>
                    <p className="text-xs text-[#17251F]/65">
                      Ketua: {reg.ketuaPac} · Sekretaris: {reg.sekretarisPac} · Kontak:{' '}
                      {reg.contactPhone}
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5 pt-1.5">
                      {reg.mandatDocUrl ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              openDocumentPreview({
                                title: reg.mandatFileName || 'Surat Mandat Resmi',
                                subtitle: reg.organizationName,
                                url: reg.mandatDocUrl || '',
                                fileName: reg.mandatFileName,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#087443]/10 text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lihat Surat Mandat
                          </button>
                          <a
                            href={reg.mandatDocUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Buka di tab baru"
                            className="p-1 rounded-lg text-[#087443] hover:bg-[#F5F8F6]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      ) : (
                        <span className="text-xs text-red-600">Surat Mandat Resmi belum diunggah</span>
                      )}
                      {reg.rekomendasiDocUrl ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              openDocumentPreview({
                                title: reg.rekomendasiFileName || 'SP / Surat Pengesahan',
                                subtitle: reg.organizationName,
                                url: reg.rekomendasiDocUrl || '',
                                fileName: reg.rekomendasiFileName,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#087443]/10 text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lihat SP / Pengesahan
                          </button>
                          <a
                            href={reg.rekomendasiDocUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Buka di tab baru"
                            className="p-1 rounded-lg text-[#087443] hover:bg-[#F5F8F6]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      ) : (
                        <span className="text-xs text-red-600">SP / Surat Pengesahan belum diunggah</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={processingVerify}
                      onClick={() => void handleVerifyRegistration(reg, 'approved')}
                      className="px-3.5 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
                    >
                      Setujui Berkas
                    </button>
                    <button
                      type="button"
                      disabled={processingVerify}
                      onClick={() => void handleVerifyRegistration(reg, 'rejected')}
                      className="px-3.5 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 cursor-pointer"
                    >
                      Tolak / Perbaiki
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Individual Delegates Verification */}
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div>
            <h2 className="font-display font-bold text-lg text-[#17251F]">
              Verifikasi & Penerbitan QR Code Peserta
            </h2>
            <p className="text-sm text-[#17251F]/65 mt-0.5">
              Klik &ldquo;Periksa&rdquo; pada peserta untuk memvalidasi biodata dan menerbitkan
              nomor registrasi serta QR Code resmi.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 text-xs font-semibold text-[#17251F]/70">
                  <th className="py-3 px-4">Nama Peserta</th>
                  <th className="py-3 px-4">Asal PAC / Organisasi</th>
                  <th className="py-3 px-4">Status Utusan</th>
                  <th className="py-3 px-4">Status Verifikasi</th>
                  <th className="py-3 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {delegates.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#17251F]">{d.fullName}</p>
                      <p className="text-xs text-[#17251F]/60 font-mono">
                        {d.registrationNumber || 'Belum bernomor'}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#17251F]/80">
                      {d.asalPac || d.organizationName}
                    </td>
                    <td className="py-3 px-4 text-xs">{d.delegateStatus}</td>
                    <td className="py-3 px-4 text-xs font-semibold">{d.verificationStatus}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDelegate(d);
                          setVerifyNote(d.verificationNote || '');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        Periksa
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Verification Modal */}
        {selectedDelegate && (
          <div
            className="fixed inset-0 z-50 bg-[#17251F]/55 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="bg-white rounded-2xl border border-[#087443]/15 max-w-lg w-full p-6 shadow-xl space-y-5">
              <div>
                <h3 className="font-display font-bold text-lg text-[#064E35]">
                  Pemeriksaan Delegasi: {selectedDelegate.fullName}
                </h3>
                <p className="text-xs text-[#17251F]/65 mt-1">
                  {selectedDelegate.asalPac} · {selectedDelegate.jabatan} ·{' '}
                  {selectedDelegate.delegateStatus}
                </p>
              </div>

              <div className="rounded-xl bg-[#F5F8F6] p-4 space-y-2 text-xs">
                {selectedDelegate.photoUrl && (
                  <div className="pb-2 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        openDocumentPreview({
                          title: `Foto Peserta - ${selectedDelegate.fullName}`,
                          subtitle: selectedDelegate.asalPac || selectedDelegate.organizationName,
                          url: selectedDelegate.photoUrl || '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#087443]/20 text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Lihat Foto Peserta
                    </button>
                  </div>
                )}
                <p>
                  <span className="font-semibold">TTL:</span> {selectedDelegate.birthPlace},{' '}
                  {selectedDelegate.birthDate}
                </p>
                <p>
                  <span className="font-semibold">Kontak:</span> {selectedDelegate.whatsapp} ·{' '}
                  {selectedDelegate.email}
                </p>
                <p>
                  <span className="font-semibold">Alamat:</span> {selectedDelegate.address}
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#17251F]">Checklist Verifikasi Panitia:</p>
                {[
                  { label: 'Surat Mandat Resmi Sah', val: checkMandat, set: setCheckMandat },
                  { label: 'SP / Surat Pengesahan Terlampir', val: checkRekom, set: setCheckRekom },
                  { label: 'Biodata & Status Peserta Penuh Valid', val: checkBiodata, set: setCheckBiodata },
                ].map((c) => (
                  <label key={c.label} className="flex items-center gap-2.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={c.val}
                      onChange={(e) => c.set(e.target.checked)}
                      className="accent-[#087443] w-4 h-4"
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                  Catatan Panitia Verifikasi
                </label>
                <textarea
                  rows={2}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="Contoh: Berkas lengkap, disetujui sebagai Peserta Penuh."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#087443]/10">
                <button
                  type="button"
                  onClick={() => setSelectedDelegate(null)}
                  className="px-4 py-2 rounded-xl border border-[#17251F]/15 text-xs font-semibold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={processingVerify}
                  onClick={() => void handleVerifyDelegate('rejected')}
                  className="px-4 py-2 rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 cursor-pointer"
                >
                  Tolak / Revisi
                </button>
                <button
                  type="button"
                  disabled={processingVerify}
                  onClick={() => void handleVerifyDelegate('verified')}
                  className="px-5 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
                >
                  Setujui & Terbitkan QR
                </button>
              </div>
            </div>
          </div>
        )}

        <DocumentPreviewModal item={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  // --- QR SCANNER WORKSPACE ---
  if (mode === 'qr_scanner') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-5">
          <div>
            <h2 className="font-display font-bold text-lg text-[#064E35]">
              Pemindaian QR Code Absensi Panitia
            </h2>
            <p className="text-sm text-[#17251F]/65 mt-1">
              Pilih sesi sidang, lalu pindai QR Code pada kartu peserta digital atau masukkan nomor
              registrasi. Sistem otomatis mencegah absensi ganda.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
              Pilih Sesi Kegiatan / Sidang
            </label>
            <select
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
            >
              {agendas.length === 0 ? (
                <option value="sesi_pleno_utama">Sidang Pleno Konfercab XII (Umum)</option>
              ) : (
                agendas.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.title} ({ag.startTime}–{ag.endTime})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="rounded-2xl bg-[#F5F8F6] border border-[#087443]/15 p-5 text-center space-y-4">
            {cameraActive ? (
              <div id="qr-reader-region" className="w-full max-w-xs mx-auto rounded-xl overflow-hidden" />
            ) : (
              <div className="py-8">
                <ScanLine className="w-12 h-12 text-[#087443]/50 mx-auto mb-2" />
                <p className="text-xs text-[#17251F]/65">
                  Kamera pemindai belum aktif. Tekan tombol di bawah untuk mulai memindai QR Code.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => void toggleCamera()}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                cameraActive
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#087443] text-white hover:bg-[#064E35]'
              }`}
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-4 h-4" />
                  Matikan Kamera
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4" />
                  Aktifkan Pemindai Kamera QR
                </>
              )}
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void processAttendanceToken(manualInput, 'manual');
            }}
            className="space-y-2 pt-2 border-t border-[#087443]/10"
          >
            <label className="block text-xs font-semibold text-[#17251F]/80">
              Input Manual Nomor Registrasi / Token QR
            </label>
            <div className="flex gap-2">
              <input
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Contoh: KFC12-DEMO-001 atau ID Delegasi"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm font-mono focus:outline-none focus:border-[#087443]"
              />
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#064E35] text-white text-sm font-semibold hover:bg-[#087443] cursor-pointer shrink-0"
              >
                Catat Hadir
              </button>
            </div>
          </form>

          {scanResultMsg && (
            <div
              className={`rounded-xl border p-4 flex items-start gap-3 ${
                scanResultMsg.type === 'success'
                  ? 'bg-[#087443]/8 border-[#087443]/25 text-[#064E35]'
                  : scanResultMsg.type === 'warning'
                    ? 'bg-[#D9A928]/12 border-[#D9A928]/35 text-[#6B4F08]'
                    : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              {scanResultMsg.type === 'success' ? (
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              ) : scanResultMsg.type === 'warning' ? (
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
              )}
              <div className="text-xs leading-relaxed">
                <p className="font-semibold">{scanResultMsg.text}</p>
              </div>
            </div>
          )}
        </div>

        {/* Recent Scans */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-base text-[#17251F]">
              Kehadiran Tercatat ({attendance.length})
            </h3>
            <button
              type="button"
              onClick={() => exportAttendanceToExcel(attendance)}
              disabled={attendance.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#087443]/20 text-xs font-semibold text-[#064E35] hover:bg-[#F5F8F6] cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Ekspor Excel
            </button>
          </div>

          {attendance.length === 0 ? (
            <div className="py-12 text-center">
              <QrCode className="w-10 h-10 text-[#087443]/40 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#17251F]">Belum Ada Data Absensi</p>
              <p className="text-xs text-[#17251F]/60 mt-1">
                Hasil pemindaian QR Code peserta akan tampil secara langsung di sini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#087443]/10 max-h-[460px] overflow-y-auto">
              {attendance.map((rec) => (
                <div key={rec.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#17251F]">{rec.delegateName}</p>
                    <p className="text-xs text-[#17251F]/65">
                      {rec.organizationName} · {rec.sessionTitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <span className="font-mono text-xs font-semibold text-[#087443] tabular-nums">
                        {rec.registrationNumber}
                      </span>
                      <p className="text-[11px] text-[#17251F]/55">Hadir ({rec.method})</p>
                    </div>
                    {isStaffWrite && (
                      <button
                        type="button"
                        onClick={() => setDeleteAttTarget(rec)}
                        title="Hapus data absensi"
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <ConfirmDialog
          open={Boolean(deleteAttTarget)}
          title="Hapus Data Absensi"
          description={`Anda yakin ingin menghapus data absensi "${deleteAttTarget?.delegateName || ''}" pada sesi "${deleteAttTarget?.sessionTitle || ''}"?`}
          confirmLabel="Ya, Hapus Absensi"
          loading={deletingAtt}
          onConfirm={() => void handleDeleteAttendance()}
          onCancel={() => setDeleteAttTarget(null)}
        />
      </div>
    );
  }

  // --- ATTENDANCE TABLE ---
  const filteredAttendance = attendance.filter(
    (a) =>
      a.delegateName.toLowerCase().includes(searchAtt.toLowerCase()) ||
      a.organizationName.toLowerCase().includes(searchAtt.toLowerCase()) ||
      a.sessionTitle.toLowerCase().includes(searchAtt.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#17251F]/40 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={searchAtt}
            onChange={(e) => setSearchAtt(e.target.value)}
            placeholder="Cari nama delegasi, PAC, atau sesi..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
          />
        </div>
        <button
          type="button"
          onClick={() => exportAttendanceToExcel(filteredAttendance)}
          disabled={filteredAttendance.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-40"
        >
          <FileSpreadsheet className="w-4 h-4" />
          Unduh Rekap Absensi (.xlsx)
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        {filteredAttendance.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#17251F]/65">
            Belum ada riwayat absensi yang sesuai.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 text-xs font-semibold text-[#17251F]/70">
                  <th className="py-3 px-4">No. Registrasi</th>
                  <th className="py-3 px-4">Nama Peserta</th>
                  <th className="py-3 px-4">Asal PAC / Organisasi</th>
                  <th className="py-3 px-4">Sesi Sidang</th>
                  <th className="py-3 px-4">Petugas</th>
                  {isStaffWrite && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {filteredAttendance.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-[#064E35] tabular-nums">
                      {a.registrationNumber}
                    </td>
                    <td className="py-3 px-4 font-semibold">{a.delegateName}</td>
                    <td className="py-3 px-4 text-xs">{a.organizationName}</td>
                    <td className="py-3 px-4 text-xs">{a.sessionTitle}</td>
                    <td className="py-3 px-4 text-xs text-[#17251F]/65">{a.scannedByName}</td>
                    {isStaffWrite && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteAttTarget(a)}
                          title="Hapus data absensi"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteAttTarget)}
        title="Hapus Data Absensi"
        description={`Anda yakin ingin menghapus data absensi "${deleteAttTarget?.delegateName || ''}" pada sesi "${deleteAttTarget?.sessionTitle || ''}"?`}
        confirmLabel="Ya, Hapus Absensi"
        loading={deletingAtt}
        onConfirm={() => void handleDeleteAttendance()}
        onCancel={() => setDeleteAttTarget(null)}
      />
    </div>
  );
};
