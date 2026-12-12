import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  IdCard,
  Plus,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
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
import { seedDemoConferenceData } from '../../lib/demoSeed';
import {
  exportAttendanceToExcel,
  exportDelegatesToExcel,
  exportDelegatesToPDF,
} from '../../lib/exportUtils';
import { downloadBulkDelegateCardsZip, IdCardImageFormat } from '../../lib/idCardExport';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import {
  AgendaItem,
  AnnouncementItem,
  AttendanceRecord,
  AuditLog,
  ConferenceDocument,
  Delegate,
  Organization,
  ROLE_LABELS,
  RegistrationStatusMode,
  SystemSettings,
  UserProfile,
  UserRole,
} from '../../types';

interface AdminModulesProps {
  section:
    | 'overview'
    | 'accounts'
    | 'committee'
    | 'organizations'
    | 'agendas'
    | 'announcements'
    | 'documents'
    | 'reports'
    | 'audit_logs'
    | 'settings';
  users: UserProfile[];
  organizations: Organization[];
  delegates: Delegate[];
  attendance: AttendanceRecord[];
  agendas: AgendaItem[];
  announcements: AnnouncementItem[];
  documents: ConferenceDocument[];
  auditLogs: AuditLog[];
  settings: SystemSettings;
  onReload: () => Promise<void>;
}

const CHART_COLORS = ['#087443', '#D9A928', '#0B8F58', '#6B7280', '#DC2626'];

export const AdminModules: React.FC<AdminModulesProps> = ({
  section,
  users,
  organizations,
  delegates,
  attendance,
  agendas,
  announcements,
  documents,
  auditLogs,
  settings,
  onReload,
}) => {
  const { profile, activeViewRole } = useAuth();
  const { showToast } = useToast();

  // Agenda Form State
  const [agTitle, setAgTitle] = useState('');
  const [agDate, setAgDate] = useState('Sabtu, 19 Desember 2026');
  const [agStart, setAgStart] = useState('08:00');
  const [agEnd, setAgEnd] = useState('10:00');
  const [agLocation, setAgLocation] = useState('Aula Islamic Centre Majalengka');
  const [agCategory, setAgCategory] = useState<AgendaItem['category']>('Sidang Pleno');
  const [agDesc, setAgDesc] = useState('');

  // Announcement Form State
  const [annTitle, setAnnTitle] = useState('');
  const [annSummary, setAnnSummary] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annCat, setAnnCat] = useState<AnnouncementItem['category']>('Pengumuman Resmi');

  // Document Form State
  const [docTitle, setDocTitle] = useState('');
  const [docCat, setDocCat] = useState<ConferenceDocument['category']>('Materi Sidang');
  const [docUrl, setDocUrl] = useState('');
  const [docAccess, setDocAccess] = useState<ConferenceDocument['accessLevel']>('public');

  // Settings State
  const [regStatus, setRegStatus] = useState<RegistrationStatusMode>(settings.registrationStatus);
  const [regDeadline, setRegDeadline] = useState(settings.registrationDeadline || '');
  const [eventDate, setEventDate] = useState(settings.eventDateLabel);
  const [eventLoc, setEventLoc] = useState(settings.eventLocation);
  const [themeTitle, setThemeTitle] = useState(settings.themeTitle);
  const [contactWa, setContactWa] = useState(settings.contactWhatsapp);
  const [contactMail, setContactMail] = useState(settings.contactEmail);
  const [saving, setSaving] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    col: string;
    id: string;
    label: string;
  } | null>(null);
  const [bulkScope, setBulkScope] = useState<'verified' | 'all'>('verified');
  const [bulkCardProgress, setBulkCardProgress] = useState<string | null>(null);

  const isStaffWrite = activeViewRole === 'super_admin' || activeViewRole === 'panitia';

  const handleBulkIdCardZip = async (format: IdCardImageFormat) => {
    const targets =
      bulkScope === 'verified'
        ? delegates.filter((d) => d.verificationStatus === 'verified')
        : delegates;

    if (targets.length === 0) {
      showToast(
        bulkScope === 'verified'
          ? 'Belum ada delegasi terverifikasi. Pilih "Semua Peserta" jika tetap ingin mengunduh.'
          : 'Belum ada data delegasi.',
        'error'
      );
      return;
    }

    setBulkCardProgress(`Menyiapkan 0 / ${targets.length}...`);
    try {
      const total = await downloadBulkDelegateCardsZip(targets, format, (done, sum) => {
        setBulkCardProgress(`Memproses ${done} / ${sum} kartu (${format.toUpperCase()})...`);
      });
      showToast(
        `${total} ID Card peserta (5,4 × 8,5 cm) berhasil diunduh dalam file ZIP (${format.toUpperCase()}).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membuat paket ZIP ID Card.',
        'error'
      );
    } finally {
      setBulkCardProgress(null);
    }
  };

  const handleUpdateUserRole = async (targetUser: UserProfile, newRole: UserRole) => {
    if (!profile) return;
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: newRole,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'UBAH_ROLE_AKUN',
        targetCollection: 'users',
        targetId: targetUser.uid,
        details: `Mengubah peran ${targetUser.displayName} menjadi ${newRole}.`,
      });
      showToast(`Peran ${targetUser.displayName} diubah ke ${ROLE_LABELS[newRole]}.`, 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
    }
  };

  const handleSaveAgenda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !agTitle.trim()) return;
    setSaving(true);
    try {
      const id = createSafeId('ag');
      await setDoc(doc(db, 'agendas', id), {
        id,
        title: agTitle.trim().slice(0, 180),
        description: agDesc.trim().slice(0, 600),
        dateLabel: agDate.trim().slice(0, 80),
        startTime: agStart.trim().slice(0, 20),
        endTime: agEnd.trim().slice(0, 20),
        location: agLocation.trim().slice(0, 160),
        category: agCategory,
        order: agendas.length + 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAgTitle('');
      setAgDesc('');
      showToast('Agenda kegiatan baru berhasil diterbitkan.', 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'agendas');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !annTitle.trim() || !annContent.trim()) return;
    setSaving(true);
    try {
      const id = createSafeId('ann');
      await setDoc(doc(db, 'announcements', id), {
        id,
        title: annTitle.trim().slice(0, 200),
        summary: (annSummary.trim() || annContent.trim().slice(0, 180)).slice(0, 400),
        content: annContent.trim().slice(0, 4000),
        category: annCat,
        authorName: profile.displayName,
        isPinned: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAnnTitle('');
      setAnnSummary('');
      setAnnContent('');
      showToast('Informasi resmi berhasil dipublikasikan.', 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'announcements');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !docTitle.trim() || !docUrl.trim()) return;
    setSaving(true);
    try {
      const id = createSafeId('doc');
      await setDoc(doc(db, 'documents', id), {
        id,
        title: docTitle.trim().slice(0, 180),
        category: docCat,
        fileUrl: docUrl.trim().slice(0, 1000),
        accessLevel: docAccess,
        uploadedByUid: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDocTitle('');
      setDocUrl('');
      showToast('Dokumen konferensi berhasil ditambahkan.', 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'documents');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      await setDoc(doc(db, 'system_settings', 'konfercab_config'), {
        registrationStatus: regStatus,
        registrationDeadline: regDeadline.trim().slice(0, 80),
        eventDateLabel: eventDate.trim().slice(0, 120),
        eventLocation: eventLoc.trim().slice(0, 200),
        themeTitle: themeTitle.trim().slice(0, 240),
        contactWhatsapp: contactWa.trim().slice(0, 40),
        contactEmail: contactMail.trim().slice(0, 200),
        centralDriveScriptUrl: (settings.centralDriveScriptUrl || '').trim().slice(0, 500),
        updatedByUid: profile.uid,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'PERBARUI_PENGATURAN_SISTEM',
        targetCollection: 'system_settings',
        targetId: 'konfercab_config',
        details: `Mengubah status pendaftaran menjadi "${regStatus}" dan konfigurasi kegiatan.`,
      });
      showToast('Pengaturan sistem berhasil disimpan dan langsung aktif di beranda.', 'success');
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'system_settings/konfercab_config');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!profile) return;
    setSaving(true);
    try {
      await seedDemoConferenceData(profile);
      showToast('Data contoh berlabel [DEMO] berhasil dimuat ke Firestore.', 'success');
      await onReload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data demo.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDelete || !profile) return;
    setSaving(true);
    try {
      await deleteDoc(doc(db, confirmDelete.col, confirmDelete.id));
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'HAPUS_DATA',
        targetCollection: confirmDelete.col,
        targetId: confirmDelete.id,
        details: `Menghapus ${confirmDelete.label}.`,
      });
      showToast(`Data ${confirmDelete.label} berhasil dihapus.`, 'success');
      setConfirmDelete(null);
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${confirmDelete.col}/${confirmDelete.id}`);
    } finally {
      setSaving(false);
    }
  };

  // --- OVERVIEW (STATISTICS + RECHARTS) ---
  if (section === 'overview') {
    const verifiedCount = delegates.filter((d) => d.verificationStatus === 'verified').length;
    const pendingCount = delegates.filter((d) =>
      ['submitted', 'in_review', 'draft'].includes(d.verificationStatus)
    ).length;

    const statusPieData = [
      { name: 'Terverifikasi', value: verifiedCount },
      { name: 'Menunggu/Proses', value: pendingCount },
      {
        name: 'Perlu Perbaikan',
        value: delegates.filter((d) => d.verificationStatus === 'rejected').length,
      },
    ].filter((x) => x.value > 0);

    const pacCountsMap = new Map<string, number>();
    delegates.forEach((d) => {
      const key = (d.asalPac || d.organizationName || 'Lainnya').replace('PAC IPNU Kec. ', '');
      pacCountsMap.set(key, (pacCountsMap.get(key) || 0) + 1);
    });
    const pacBarData = Array.from(pacCountsMap.entries())
      .slice(0, 8)
      .map(([name, jumlah]) => ({ name, jumlah }));

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Total Delegasi', value: delegates.length, sub: 'Terdaftar di sistem' },
            { label: 'Terverifikasi & QR', value: verifiedCount, sub: 'Siap mengikuti sidang' },
            { label: 'Organisasi PAC/PK/PR', value: organizations.length, sub: 'Unit kepengurusan' },
            { label: 'Rekam Absensi Hadir', value: attendance.length, sub: 'Total scan tercatat' },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-[#087443]/12 p-5"
            >
              <p className="text-xs font-semibold text-[#17251F]/60">{kpi.label}</p>
              <p className="font-display font-extrabold text-3xl text-[#064E35] mt-2 tabular-nums">
                {kpi.value}
              </p>
              <p className="text-xs text-[#17251F]/55 mt-1">{kpi.sub}</p>
            </div>
          ))}
        </div>

        {delegates.length === 0 && activeViewRole === 'super_admin' && (
          <div className="bg-white rounded-2xl border border-[#D9A928]/35 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-base text-[#17251F]">
                Database Masih Kosong
              </h3>
              <p className="text-sm text-[#17251F]/70 mt-0.5">
                Anda dapat memuat satu set data contoh berlabel [DEMO] untuk menguji grafik, kartu
                QR, jadwal, dan pengumuman Konfercab XII.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSeedDemo()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] cursor-pointer shrink-0"
            >
              <Database className="w-4 h-4" />
              {saving ? 'Memuat...' : 'Muat Data Demo [DEMO]'}
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#087443]/12 p-6">
            <h3 className="font-display font-bold text-base text-[#17251F] mb-4">
              Sebaran Delegasi per PAC / Organisasi
            </h3>
            {pacBarData.length === 0 ? (
              <p className="text-sm text-[#17251F]/55 py-16 text-center">
                Grafik akan tampil setelah delegasi terdaftar.
              </p>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={pacBarData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="jumlah" fill="#087443" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#087443]/12 p-6">
            <h3 className="font-display font-bold text-base text-[#17251F] mb-4">
              Status Verifikasi Peserta
            </h3>
            {statusPieData.length === 0 ? (
              <p className="text-sm text-[#17251F]/55 py-16 text-center">
                Belum ada data status verifikasi.
              </p>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label
                    >
                      {statusPieData.map((entry, idx) => (
                        <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- ACCOUNTS & COMMITTEE ---
  if (section === 'accounts' || section === 'committee') {
    const displayedUsers =
      section === 'committee'
        ? users.filter((u) => u.role === 'panitia' || u.role === 'super_admin')
        : users;

    return (
      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        <div className="p-6 border-b border-[#087443]/10 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg text-[#17251F]">
              {section === 'committee'
                ? 'Manajemen Panitia & Administrator'
                : 'Manajemen Akun Pengguna'}
            </h2>
            <p className="text-xs text-[#17251F]/65 mt-0.5">
              {activeViewRole === 'super_admin'
                ? 'Tetapkan peran atau hapus akun Panitia, PAC, PK, PR, dan Delegasi secara manual.'
                : 'Kelola dan hapus data akun Panitia, PAC, PK, PR, atau Delegasi secara manual.'}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#087443] tabular-nums">
            {displayedUsers.length} Akun
          </span>
        </div>

        {displayedUsers.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#17251F]/60">
            <Shield className="w-8 h-8 text-[#087443]/40 mx-auto mb-2" />
            Belum ada akun pada kategori ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 text-xs font-semibold text-[#17251F]/70">
                  <th className="py-3 px-4">Nama & Email</th>
                  <th className="py-3 px-4">Wilayah / Organisasi</th>
                  <th className="py-3 px-4">Peran Saat Ini</th>
                  {activeViewRole === 'super_admin' && (
                    <th className="py-3 px-4 text-right">Ubah Hak Akses</th>
                  )}
                  {isStaffWrite && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {displayedUsers.map((u) => {
                  const isProtectedAccount =
                    u.uid === profile?.uid ||
                    u.email === 'konfercab.ipnumjl@gmail.com' ||
                    (activeViewRole !== 'super_admin' && u.role === 'super_admin');

                  return (
                    <tr key={u.uid}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#17251F]">{u.displayName}</p>
                        <p className="text-xs text-[#17251F]/60">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {u.tingkatKepengurusan} · {u.wilayah}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold text-[#064E35]">
                        {ROLE_LABELS[u.role]}
                      </td>
                      {activeViewRole === 'super_admin' && (
                        <td className="py-3 px-4 text-right">
                          <select
                            value={u.role}
                            disabled={u.email === 'konfercab.ipnumjl@gmail.com'}
                            onChange={(e) =>
                              void handleUpdateUserRole(u, e.target.value as UserRole)
                            }
                            className="px-3 py-1.5 rounded-lg border border-[#17251F]/15 text-xs font-medium bg-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            <option value="super_admin">Administrator</option>
                            <option value="panitia">Panitia</option>
                            <option value="pac">PAC</option>
                            <option value="pk">PK</option>
                            <option value="pr">PR</option>
                            <option value="delegasi">Delegasi</option>
                          </select>
                        </td>
                      )}
                      {isStaffWrite && (
                        <td className="py-3 px-4 text-right">
                          {isProtectedAccount ? (
                            <span
                              title="Akun utama atau akun yang sedang login tidak dapat dihapus"
                              className="inline-block text-[11px] font-medium text-[#17251F]/40 px-2 py-1"
                            >
                              Terlindung
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDelete({
                                  col: 'users',
                                  id: u.uid,
                                  label: `Akun "${u.displayName}" (${u.email})`,
                                })
                              }
                              title="Hapus akun ini"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <ConfirmDialog
          open={Boolean(confirmDelete)}
          title="Hapus Data Akun"
          description={`Anda yakin ingin menghapus ${confirmDelete?.label || 'akun ini'} dari sistem? Akses dashboard akun tersebut akan langsung dicabut.`}
          confirmLabel="Ya, Hapus Akun"
          loading={saving}
          onConfirm={() => void handleDeleteConfirmed()}
          onCancel={() => setConfirmDelete(null)}
        />
      </div>
    );
  }

  // --- ORGANIZATIONS ---
  if (section === 'organizations') {
    return (
      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        <div className="p-6 border-b border-[#087443]/10 flex items-center justify-between">
          <div>
            <h2 className="font-display font-bold text-lg text-[#17251F]">
              Daftar Organisasi PAC / PK / PR Majalengka
            </h2>
            <p className="text-xs text-[#17251F]/65 mt-0.5">
              Seluruh pimpinan kepengurusan yang telah mengisi profil organisasi.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-[#087443] tabular-nums">
            {organizations.length} Unit
          </span>
        </div>

        {organizations.length === 0 ? (
          <div className="p-12 text-center text-sm text-[#17251F]/60">
            <Building2 className="w-8 h-8 text-[#087443]/40 mx-auto mb-2" />
            Belum ada data organisasi terdaftar.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 text-xs font-semibold text-[#17251F]/70">
                  <th className="py-3 px-4">Nama Organisasi</th>
                  <th className="py-3 px-4">Ketua & Sekretaris</th>
                  <th className="py-3 px-4">Kontak</th>
                  <th className="py-3 px-4">Status</th>
                  {isStaffWrite && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {organizations.map((org) => (
                  <tr key={org.id}>
                    <td className="py-3 px-4 font-semibold">{org.name}</td>
                    <td className="py-3 px-4 text-xs">
                      Ketua: {org.ketuaName} · Sekr: {org.sekretarisName}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {org.phone} · {org.email}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold text-[#087443]">{org.status}</td>
                    {isStaffWrite && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDelete({
                              col: 'organizations',
                              id: org.id,
                              label: `Organisasi "${org.name}"`,
                            })
                          }
                          title="Hapus data organisasi"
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

        <ConfirmDialog
          open={Boolean(confirmDelete)}
          title="Hapus Data Organisasi PAC / PK / PR"
          description={`Anda yakin ingin menghapus ${confirmDelete?.label || 'organisasi ini'}? Tindakan ini tidak dapat dibatalkan.`}
          confirmLabel="Ya, Hapus Organisasi"
          loading={saving}
          onConfirm={() => void handleDeleteConfirmed()}
          onCancel={() => setConfirmDelete(null)}
        />
      </div>
    );
  }

  // --- AGENDAS ---
  if (section === 'agendas') {
    return (
      <div className="space-y-6">
        {isStaffWrite && (
          <form
            onSubmit={handleSaveAgenda}
            className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-base text-[#064E35]">
              Tambah Jadwal Agenda Konfercab XII
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Nama Agenda / Sidang *</label>
                <input
                  required
                  value={agTitle}
                  onChange={(e) => setAgTitle(e.target.value)}
                  placeholder="Contoh: Sidang Pleno II Pembahasan LPJ"
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Kategori</label>
                <select
                  value={agCategory}
                  onChange={(e) => setAgCategory(e.target.value as AgendaItem['category'])}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                >
                  <option value="Pembukaan">Pembukaan</option>
                  <option value="Sidang Pleno">Sidang Pleno</option>
                  <option value="Sidang Komisi">Sidang Komisi</option>
                  <option value="Pemilihan">Pemilihan</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tanggal *</label>
                <input
                  required
                  value={agDate}
                  onChange={(e) => setAgDate(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold mb-1">Mulai</label>
                  <input
                    required
                    value={agStart}
                    onChange={(e) => setAgStart(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#17251F]/15 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Selesai</label>
                  <input
                    required
                    value={agEnd}
                    onChange={(e) => setAgEnd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#17251F]/15 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Lokasi *</label>
                <input
                  required
                  value={agLocation}
                  onChange={(e) => setAgLocation(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold mb-1">Keterangan Singkat</label>
                <input
                  value={agDesc}
                  onChange={(e) => setAgDesc(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Simpan Agenda
            </button>
          </form>
        )}

        <div className="bg-white rounded-2xl border border-[#087443]/12 divide-y divide-[#087443]/10">
          {agendas.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#17251F]/60">Belum ada agenda kegiatan.</p>
          ) : (
            agendas.map((ag) => (
              <div key={ag.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#087443]">
                    {ag.category} · {ag.dateLabel} · {ag.startTime}–{ag.endTime} WIB
                  </p>
                  <p className="font-display font-bold text-base text-[#17251F] mt-0.5">
                    {ag.title}
                  </p>
                  <p className="text-xs text-[#17251F]/65 mt-0.5">{ag.location}</p>
                </div>
                {isStaffWrite && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete({ col: 'agendas', id: ag.id, label: ag.title })}
                    className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <ConfirmDialog
          open={Boolean(confirmDelete)}
          title="Hapus Data?"
          description={`Hapus "${confirmDelete?.label}" secara permanen?`}
          loading={saving}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void handleDeleteConfirmed()}
        />
      </div>
    );
  }

  // --- ANNOUNCEMENTS / INFO ---
  if (section === 'announcements') {
    return (
      <div className="space-y-6">
        {isStaffWrite && (
          <form
            onSubmit={handleSaveAnnouncement}
            className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-base text-[#064E35]">
              Terbitkan Pengumuman, Tata Tertib, atau Persyaratan
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Judul Informasi *</label>
                <input
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Kategori *</label>
                <select
                  value={annCat}
                  onChange={(e) => setAnnCat(e.target.value as AnnouncementItem['category'])}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                >
                  <option value="Pengumuman Resmi">Pengumuman Resmi</option>
                  <option value="Tata Tertib">Tata Tertib</option>
                  <option value="Persyaratan">Persyaratan</option>
                  <option value="Informasi Penyelenggaraan">Informasi Penyelenggaraan</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Ringkasan Singkat</label>
                <input
                  value={annSummary}
                  onChange={(e) => setAnnSummary(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold mb-1">Isi Lengkap *</label>
                <textarea
                  required
                  rows={3}
                  value={annContent}
                  onChange={(e) => setAnnContent(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Publikasikan Informasi
            </button>
          </form>
        )}

        <div className="bg-white rounded-2xl border border-[#087443]/12 divide-y divide-[#087443]/10">
          {announcements.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#17251F]/60">Belum ada pengumuman.</p>
          ) : (
            announcements.map((ann) => (
              <div key={ann.id} className="p-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#087443]">
                    {ann.category} · {ann.authorName}
                  </p>
                  <p className="font-display font-bold text-base text-[#17251F] mt-0.5">
                    {ann.title}
                  </p>
                  <p className="text-sm text-[#17251F]/70 mt-1">{ann.content}</p>
                </div>
                {isStaffWrite && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({ col: 'announcements', id: ann.id, label: ann.title })
                    }
                    className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <ConfirmDialog
          open={Boolean(confirmDelete)}
          title="Hapus Informasi?"
          description={`Hapus "${confirmDelete?.label}" secara permanen?`}
          loading={saving}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void handleDeleteConfirmed()}
        />
      </div>
    );
  }

  // --- DOCUMENTS ---
  if (section === 'documents') {
    return (
      <div className="space-y-6">
        {isStaffWrite && (
          <form
            onSubmit={handleSaveDocument}
            className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-base text-[#064E35]">
              Tambah Dokumen Konferensi
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Judul Dokumen *</label>
                <input
                  required
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Kategori</label>
                <select
                  value={docCat}
                  onChange={(e) => setDocCat(e.target.value as ConferenceDocument['category'])}
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                >
                  <option value="Materi Sidang">Materi Sidang</option>
                  <option value="Tata Tertib">Tata Tertib</option>
                  <option value="Administrasi">Administrasi</option>
                  <option value="Panduan">Panduan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tautan Berkas (URL) *</label>
                <input
                  type="url"
                  required
                  value={docUrl}
                  onChange={(e) => setDocUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Tingkat Akses</label>
                <select
                  value={docAccess}
                  onChange={(e) =>
                    setDocAccess(e.target.value as ConferenceDocument['accessLevel'])
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[#17251F]/15 text-sm"
                >
                  <option value="public">Publik (Tampil di Beranda)</option>
                  <option value="participants">Khusus Peserta Terdaftar</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Simpan Dokumen
            </button>
          </form>
        )}

        <div className="bg-white rounded-2xl border border-[#087443]/12 divide-y divide-[#087443]/10">
          {documents.length === 0 ? (
            <p className="p-8 text-center text-sm text-[#17251F]/60">Belum ada dokumen.</p>
          ) : (
            documents.map((d) => (
              <div key={d.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#087443]">
                    {d.category} · {d.accessLevel === 'public' ? 'Publik' : 'Peserta'}
                  </p>
                  <p className="font-display font-bold text-base text-[#17251F] mt-0.5">{d.title}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={d.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#087443]/20 text-xs font-semibold text-[#064E35]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Buka
                  </a>
                  {isStaffWrite && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDelete({ col: 'documents', id: d.id, label: d.title })
                      }
                      className="p-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        <ConfirmDialog
          open={Boolean(confirmDelete)}
          title="Hapus Dokumen?"
          description={`Hapus "${confirmDelete?.label}" secara permanen?`}
          loading={saving}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => void handleDeleteConfirmed()}
        />
      </div>
    );
  }

  // --- REPORTS & EXPORT ---
  if (section === 'reports') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#087443]/10 text-[#087443] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <h3 className="font-display font-bold text-lg text-[#17251F]">
            Rekapitulasi Data Delegasi ({delegates.length})
          </h3>
          <p className="text-sm text-[#17251F]/65">
            Unduh seluruh daftar peserta delegasi lengkap dengan nomor registrasi, asal PAC, dan
            status verifikasi.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={delegates.length === 0}
              onClick={() => exportDelegatesToExcel(delegates)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Ekspor Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={delegates.length === 0}
              onClick={() => exportDelegatesToPDF(delegates)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#087443]/25 text-[#064E35] text-xs font-semibold hover:bg-[#F5F8F6] cursor-pointer disabled:opacity-40"
            >
              <FileText className="w-4 h-4" />
              Ekspor PDF (.pdf)
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-[#D9A928]/15 text-[#6B4F08] flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <h3 className="font-display font-bold text-lg text-[#17251F]">
            Rekapitulasi Absensi QR ({attendance.length})
          </h3>
          <p className="text-sm text-[#17251F]/65">
            Unduh laporan kehadiran peserta per sesi sidang hasil pemindaian QR Code panitia.
          </p>
          <div className="pt-2">
            <button
              type="button"
              disabled={attendance.length === 0}
              onClick={() => exportAttendanceToExcel(attendance)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#064E35] text-white text-xs font-semibold hover:bg-[#087443] cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Ekspor Absensi Excel (.xlsx)
            </button>
          </div>
        </div>

        <div className="md:col-span-2 bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl bg-[#087443]/10 text-[#087443] flex items-center justify-center shrink-0">
                <IdCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg text-[#17251F]">
                  Unduh Massal ID Card Peserta (5,4 × 8,5 cm)
                </h3>
                <p className="text-sm text-[#17251F]/65 mt-0.5">
                  {bulkCardProgress ||
                    'Ekspor seluruh kartu peserta beserta foto, nama, asal PAC/PK/PR, dan QR Code dalam format PNG atau JPG (arsip ZIP siap cetak).'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={bulkScope}
                onChange={(e) => setBulkScope(e.target.value as 'verified' | 'all')}
                disabled={bulkCardProgress !== null}
                className="px-3.5 py-2.5 rounded-xl border border-[#087443]/20 bg-[#F5F8F6] text-xs font-semibold text-[#064E35] cursor-pointer"
              >
                <option value="verified">
                  Hanya Terverifikasi (
                  {delegates.filter((d) => d.verificationStatus === 'verified').length})
                </option>
                <option value="all">Semua Delegasi ({delegates.length})</option>
              </select>
              <button
                type="button"
                disabled={delegates.length === 0 || bulkCardProgress !== null}
                onClick={() => void handleBulkIdCardZip('png')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
                Unduh Massal PNG (.zip)
              </button>
              <button
                type="button"
                disabled={delegates.length === 0 || bulkCardProgress !== null}
                onClick={() => void handleBulkIdCardZip('jpg')}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#087443]/25 text-[#064E35] text-xs font-semibold hover:bg-[#F5F8F6] cursor-pointer disabled:opacity-40"
              >
                <Download className="w-4 h-4" />
                Unduh Massal JPG (.zip)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- AUDIT LOGS ---
  if (section === 'audit_logs') {
    return (
      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        <div className="p-6 border-b border-[#087443]/10">
          <h2 className="font-display font-bold text-lg text-[#17251F]">Audit Log Aktivitas</h2>
          <p className="text-xs text-[#17251F]/65 mt-0.5">
            Catatan transaksi sistem yang bersifat permanen (immutable) untuk akuntabilitas
            Konfercab XII.
          </p>
        </div>
        {auditLogs.length === 0 ? (
          <p className="p-10 text-center text-sm text-[#17251F]/60">Belum ada catatan log.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 font-semibold text-[#17251F]/70">
                  <th className="py-3 px-4">Pelaku</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Aksi</th>
                  <th className="py-3 px-4">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-semibold">{log.actorName}</td>
                    <td className="py-3 px-4 font-mono">{log.actorRole}</td>
                    <td className="py-3 px-4 font-mono text-[#087443]">{log.action}</td>
                    <td className="py-3 px-4 text-[#17251F]/80">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // --- SYSTEM SETTINGS ---
  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-2xl border border-[#087443]/12 p-6 sm:p-8 space-y-5"
      >
        <div>
          <h2 className="font-display font-bold text-lg text-[#064E35]">
            Pengaturan Sistem & Status Pendaftaran Konfercab XII
          </h2>
          <p className="text-xs text-[#17251F]/65 mt-1">
            Perubahan di sini langsung diperbarui pada halaman beranda publik SIK Konfercab XII.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1">Status Pendaftaran Publik</label>
            <select
              value={regStatus}
              onChange={(e) => setRegStatus(e.target.value as RegistrationStatusMode)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm font-semibold"
            >
              <option value="open">Pendaftaran Dibuka</option>
              <option value="verifying">Dalam Proses Verifikasi</option>
              <option value="closed">Pendaftaran Ditutup</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Batas Akhir Pendaftaran</label>
            <input
              value={regDeadline}
              onChange={(e) => setRegDeadline(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Tanggal Pelaksanaan</label>
            <input
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Lokasi Kegiatan</label>
            <input
              required
              value={eventLoc}
              onChange={(e) => setEventLoc(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Tema Resmi Konfercab XII</label>
            <input
              required
              value={themeTitle}
              onChange={(e) => setThemeTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">WhatsApp Sekretariat</label>
            <input
              required
              value={contactWa}
              onChange={(e) => setContactWa(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Email Resmi</label>
            <input
              type="email"
              required
              value={contactMail}
              onChange={(e) => setContactMail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#087443]/10">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSeedDemo()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#D9A928]/40 bg-[#D9A928]/10 text-[#6B4F08] text-xs font-semibold hover:bg-[#D9A928]/20 cursor-pointer"
          >
            <Database className="w-4 h-4" />
            Muat Data Contoh [DEMO]
          </button>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan Sistem'}
          </button>
        </div>
      </form>
    </div>
  );
};
