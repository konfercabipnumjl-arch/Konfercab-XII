import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  IdCard,
  Megaphone,
  QrCode,
  Users,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { DashboardLayout, DashboardSectionId } from '../components/dashboard/DashboardLayout';
import { DelegateRegistrationModule } from '../components/dashboard/DelegateRegistrationModule';
import { VerificationAndQrScanner } from '../components/dashboard/VerificationAndQrScanner';
import { AdminModules } from '../components/dashboard/AdminModules';
import { CentralDriveModule } from '../components/dashboard/CentralDriveModule';
import { DigitalIdCard } from '../components/dashboard/DigitalIdCard';
import {
  AgendaItem,
  AnnouncementItem,
  AttendanceRecord,
  AuditLog,
  CentralFile,
  ConferenceDocument,
  Delegate,
  Organization,
  ROLE_LABELS,
  Registration,
  SystemSettings,
  UserProfile,
} from '../types';

interface DashboardPageProps {
  onBackToLanding: () => void;
}

const DEFAULT_SETTINGS: SystemSettings = {
  registrationStatus: 'open',
  registrationDeadline: 'Belum ditetapkan',
  eventDateLabel: 'Jadwal resmi diumumkan oleh Panitia PC IPNU Kab. Majalengka',
  eventLocation: 'Kabupaten Majalengka, Jawa Barat',
  themeTitle: 'Konferensi Cabang XII PC IPNU Kabupaten Majalengka',
  contactWhatsapp: '0812-0000-1212',
  contactEmail: 'konfercab.ipnumjl@gmail.com',
  updatedByUid: 'system',
};

function toEpochMillis(ts: unknown): number {
  if (!ts) return Date.now();
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    const fn = (ts as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(ts);
  }
  if (ts instanceof Date) return ts.getTime();
  return 0;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onBackToLanding }) => {
  const { profile, authReady, activeViewRole, updateOwnProfile } = useAuth();
  const [section, setSection] = useState<DashboardSectionId>('overview');
  const [loadingData, setLoadingData] = useState(true);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [delegates, setDelegates] = useState<Delegate[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [agendas, setAgendas] = useState<AgendaItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [documents, setDocuments] = useState<ConferenceDocument[]>([]);
  const [centralFiles, setCentralFiles] = useState<CentralFile[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);

  // Editable Profile State for Delegasi
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editWilayah, setEditWilayah] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (profile) {
      setEditName(profile.displayName || '');
      setEditPhone(profile.phone || '');
      setEditWilayah(profile.wilayah || '');
    }
  }, [profile]);

  const loadDashboardData = useCallback(async () => {
    if (!authReady || !profile) return;
    setLoadingData(true);
    const actualIsStaff = profile.role === 'super_admin' || profile.role === 'panitia';

    try {
      // Public conference content
      const [settingSnap, agendaSnap, annSnap, docSnap] = await Promise.all([
        getDoc(doc(db, 'system_settings', 'konfercab_config')),
        getDocs(query(collection(db, 'agendas'), orderBy('order', 'asc'), limit(50))),
        getDocs(query(collection(db, 'announcements'), limit(50))),
        getDocs(query(collection(db, 'documents'), limit(50))),
      ]);

      if (settingSnap.exists()) setSettings(settingSnap.data() as SystemSettings);
      setAgendas(agendaSnap.docs.map((d) => d.data() as AgendaItem));
      setAnnouncements(annSnap.docs.map((d) => d.data() as AnnouncementItem));
      setDocuments(docSnap.docs.map((d) => d.data() as ConferenceDocument));

      if (actualIsStaff) {
        const [usersSnap, orgsSnap, delsSnap, regsSnap, attSnap, centralSnap] = await Promise.all([
          getDocs(query(collection(db, 'users'), limit(100))),
          getDocs(query(collection(db, 'organizations'), limit(100))),
          getDocs(query(collection(db, 'delegates'), limit(200))),
          getDocs(query(collection(db, 'registrations'), limit(100))),
          getDocs(query(collection(db, 'attendance'), limit(200))),
          getDocs(query(collection(db, 'central_files'), limit(200))),
        ]);
        setUsers(usersSnap.docs.map((d) => d.data() as UserProfile));
        setOrganizations(orgsSnap.docs.map((d) => d.data() as Organization));
        setDelegates(delsSnap.docs.map((d) => d.data() as Delegate));
        setRegistrations(regsSnap.docs.map((d) => d.data() as Registration));
        setAttendance(attSnap.docs.map((d) => d.data() as AttendanceRecord));
        setCentralFiles(
          centralSnap.docs
            .map((d) => d.data() as CentralFile)
            .sort((a, b) => toEpochMillis(b.createdAt) - toEpochMillis(a.createdAt))
        );

        if (profile.role === 'super_admin') {
          const logSnap = await getDocs(
            query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(60))
          );
          setAuditLogs(logSnap.docs.map((d) => d.data() as AuditLog));
        }
      } else if (profile.role === 'delegasi') {
        const [delByOwner, delByEmail, attByOwner, attByEmail] = await Promise.all([
          getDocs(query(collection(db, 'delegates'), where('ownerUid', '==', profile.uid), limit(20))),
          getDocs(query(collection(db, 'delegates'), where('email', '==', profile.email), limit(20))),
          getDocs(query(collection(db, 'attendance'), where('ownerUid', '==', profile.uid), limit(50))),
          getDocs(query(collection(db, 'attendance'), where('delegateEmail', '==', profile.email), limit(50))),
        ]);
        const delMap = new Map<string, Delegate>();
        delByOwner.docs.forEach((d) => delMap.set(d.id, d.data() as Delegate));
        delByEmail.docs.forEach((d) => delMap.set(d.id, d.data() as Delegate));
        setDelegates(Array.from(delMap.values()));

        const attMap = new Map<string, AttendanceRecord>();
        attByOwner.docs.forEach((d) => attMap.set(d.id, d.data() as AttendanceRecord));
        attByEmail.docs.forEach((d) => attMap.set(d.id, d.data() as AttendanceRecord));
        setAttendance(Array.from(attMap.values()));
      } else {
        // PAC / PK / PR scoped queries
        const [orgsSnap, delsSnap, regsSnap, attSnap] = await Promise.all([
          getDocs(query(collection(db, 'organizations'), where('ownerUid', '==', profile.uid), limit(20))),
          getDocs(query(collection(db, 'delegates'), where('ownerUid', '==', profile.uid), limit(100))),
          getDocs(query(collection(db, 'registrations'), where('ownerUid', '==', profile.uid), limit(20))),
          getDocs(query(collection(db, 'attendance'), where('ownerUid', '==', profile.uid), limit(100))),
        ]);
        setOrganizations(orgsSnap.docs.map((d) => d.data() as Organization));
        setDelegates(delsSnap.docs.map((d) => d.data() as Delegate));
        setRegistrations(regsSnap.docs.map((d) => d.data() as Registration));
        setAttendance(attSnap.docs.map((d) => d.data() as AttendanceRecord));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'dashboard');
    } finally {
      setLoadingData(false);
    }
  }, [authReady, profile]);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  // Real-time document, registration, & delegate updates for Panitia & Admin
  useEffect(() => {
    if (!authReady || !profile) return;
    const actualIsStaff = profile.role === 'super_admin' || profile.role === 'panitia';
    if (!actualIsStaff) return;

    const unsubCentral = onSnapshot(
      query(collection(db, 'central_files'), limit(200)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CentralFile)
          .sort((a, b) => toEpochMillis(b.createdAt) - toEpochMillis(a.createdAt));
        setCentralFiles(list);
      },
      (err) => {
        console.warn('Pembaruan real-time central_files tertunda:', err);
      }
    );

    const unsubRegs = onSnapshot(
      query(collection(db, 'registrations'), limit(100)),
      (snap) => {
        setRegistrations(snap.docs.map((d) => d.data() as Registration));
      },
      (err) => {
        console.warn('Pembaruan real-time registrations tertunda:', err);
      }
    );

    const unsubDels = onSnapshot(
      query(collection(db, 'delegates'), limit(200)),
      (snap) => {
        setDelegates(snap.docs.map((d) => d.data() as Delegate));
      },
      (err) => {
        console.warn('Pembaruan real-time delegates tertunda:', err);
      }
    );

    return () => {
      unsubCentral();
      unsubRegs();
      unsubDels();
    };
  }, [authReady, profile]);

  const renderContent = () => {
    if (loadingData) {
      return (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 bg-white rounded-2xl border border-[#087443]/10" />
            ))}
          </div>
          <div className="h-72 bg-white rounded-2xl border border-[#087443]/10" />
        </div>
      );
    }

    // Staff-only modules (Super Admin & Panitia)
    if (
      section === 'accounts' ||
      section === 'committee' ||
      section === 'organizations' ||
      section === 'agendas' ||
      section === 'announcements' ||
      section === 'documents' ||
      section === 'reports' ||
      section === 'audit_logs' ||
      section === 'settings' ||
      (section === 'overview' && (activeViewRole === 'super_admin' || activeViewRole === 'panitia'))
    ) {
      return (
        <AdminModules
          section={section as Parameters<typeof AdminModules>[0]['section']}
          users={users}
          organizations={organizations}
          delegates={delegates}
          attendance={attendance}
          agendas={agendas}
          announcements={announcements}
          documents={documents}
          auditLogs={auditLogs}
          settings={settings}
          onReload={loadDashboardData}
        />
      );
    }

    if (section === 'central_drive' && (activeViewRole === 'super_admin' || activeViewRole === 'panitia')) {
      return (
        <CentralDriveModule
          centralFiles={centralFiles}
          delegates={delegates}
          registrations={registrations}
          settings={settings}
          onReload={loadDashboardData}
        />
      );
    }

    if (section === 'verification' || section === 'qr_scanner' || section === 'attendance') {
      return (
        <VerificationAndQrScanner
          mode={section}
          delegates={delegates}
          registrations={registrations}
          agendas={agendas}
          attendance={attendance}
          centralFiles={centralFiles}
          onReload={loadDashboardData}
        />
      );
    }

    if (
      section === 'pac_profile' ||
      section === 'pac_registration' ||
      section === 'delegates' ||
      section === 'my_card'
    ) {
      return (
        <DelegateRegistrationModule
          mode={section}
          organizations={organizations}
          registrations={registrations}
          delegates={delegates}
          onReload={loadDashboardData}
        />
      );
    }

    if (section === 'my_profile') {
      return (
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 sm:p-8 max-w-2xl space-y-6">
          <div>
            <h2 className="font-display font-bold text-lg text-[#064E35]">
              Profil Peserta & Identitas Organisasi
            </h2>
            <p className="text-xs text-[#17251F]/65 mt-1">
              Informasi akun Anda yang terdaftar pada SIK Konfercab XII IPNU Kabupaten Majalengka.
            </p>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingProfile(true);
              try {
                await updateOwnProfile({
                  displayName: editName.trim(),
                  phone: editPhone.trim(),
                  wilayah: editWilayah.trim(),
                });
              } finally {
                setSavingProfile(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold mb-1">Nama Lengkap</label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Asal Organisasi / Wilayah</label>
              <input
                value={editWilayah}
                onChange={(e) => setEditWilayah(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Nomor WhatsApp</label>
              <input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-5 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] cursor-pointer"
            >
              {savingProfile ? 'Menyimpan...' : 'Simpan Perubahan Profil'}
            </button>
          </form>
        </div>
      );
    }

    if (section === 'my_attendance') {
      return (
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
          <h2 className="font-display font-bold text-lg text-[#17251F]">
            Riwayat Absensi Persidangan Saya
          </h2>
          {attendance.length === 0 ? (
            <div className="py-10 text-center">
              <QrCode className="w-10 h-10 text-[#087443]/40 mx-auto mb-2" />
              <p className="text-sm text-[#17251F]/65">
                Belum ada riwayat absensi. Tunjukkan QR Code kartu peserta Anda kepada panitia saat
                memasuki ruang sidang.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#087443]/10">
              {attendance.map((a) => (
                <div key={a.id} className="py-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-sm text-[#17251F]">{a.sessionTitle}</p>
                    <p className="text-xs text-[#17251F]/60">
                      {a.delegateName} · {a.registrationNumber}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#087443]">
                    <CheckCircle2 className="w-4 h-4" />
                    Hadir
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (section === 'conference_info') {
      return (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
            <h3 className="font-display font-bold text-lg text-[#064E35] flex items-center gap-2">
              <Calendar className="w-5 h-5" />
              Jadwal Kegiatan Konfercab XII
            </h3>
            {agendas.length === 0 ? (
              <p className="text-sm text-[#17251F]/60">Belum ada jadwal kegiatan diterbitkan.</p>
            ) : (
              <div className="divide-y divide-[#087443]/10">
                {agendas.map((ag) => (
                  <div key={ag.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#087443]">{ag.category}</p>
                      <p className="font-semibold text-sm text-[#17251F]">{ag.title}</p>
                    </div>
                    <p className="font-mono text-xs text-[#17251F]/70">
                      {ag.dateLabel} · {ag.startTime}–{ag.endTime} WIB ({ag.location})
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
            <h3 className="font-display font-bold text-lg text-[#064E35] flex items-center gap-2">
              <Megaphone className="w-5 h-5" />
              Pengumuman & Tata Tertib Resmi
            </h3>
            {announcements.length === 0 ? (
              <p className="text-sm text-[#17251F]/60">Belum ada pengumuman resmi.</p>
            ) : (
              <div className="space-y-3">
                {announcements.map((ann) => (
                  <div key={ann.id} className="p-4 rounded-xl bg-[#F5F8F6] border border-[#087443]/10">
                    <p className="text-xs font-semibold text-[#087443]">{ann.category}</p>
                    <p className="font-bold text-sm text-[#17251F] mt-0.5">{ann.title}</p>
                    <p className="text-xs text-[#17251F]/75 mt-1 leading-relaxed">{ann.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 space-y-4">
            <h3 className="font-display font-bold text-lg text-[#064E35]">Dokumen Konferensi</h3>
            {documents.length === 0 ? (
              <p className="text-sm text-[#17251F]/60">Belum ada dokumen tersedia.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {documents.map((d) => (
                  <a
                    key={d.id}
                    href={d.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-4 rounded-xl bg-[#F5F8F6] border border-[#087443]/12 flex items-center justify-between gap-3 hover:border-[#087443]/40"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#087443]">{d.category}</p>
                      <p className="text-sm font-bold text-[#17251F]">{d.title}</p>
                    </div>
                    <Download className="w-4 h-4 text-[#087443] shrink-0" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    }

    // OVERVIEW for PAC / PK / PR / Delegasi
    const verifiedDels = delegates.filter((d) => d.verificationStatus === 'verified');
    const currentReg = registrations[0];

    return (
      <div className="space-y-6">
        <div className="bg-gradient-to-r from-[#064E35] to-[#087443] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#F5C542]">
              {ROLE_LABELS[activeViewRole]}
            </p>
            <h2 className="font-display font-bold text-2xl mt-1">
              Selamat Datang, {profile?.displayName}
            </h2>
            <p className="text-sm text-white/80 mt-1">
              {profile?.organizationName || profile?.wilayah} · Konfercab XII IPNU Majalengka
            </p>
          </div>
          {activeViewRole !== 'delegasi' ? (
            <button
              type="button"
              onClick={() => setSection('delegates')}
              className="px-5 py-2.5 rounded-xl bg-[#F5C542] text-[#064E35] text-sm font-bold hover:bg-[#D9A928] transition-colors cursor-pointer shrink-0"
            >
              Kelola Delegasi
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSection('my_card')}
              className="px-5 py-2.5 rounded-xl bg-[#F5C542] text-[#064E35] text-sm font-bold hover:bg-[#D9A928] transition-colors cursor-pointer shrink-0"
            >
              Lihat Kartu Peserta QR
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl border border-[#087443]/12 p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#17251F]/60">
              <span>Delegasi Terdaftar</span>
              <Users className="w-4 h-4 text-[#087443]" />
            </div>
            <p className="font-display font-extrabold text-3xl text-[#064E35] mt-2 tabular-nums">
              {delegates.length}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#087443]/12 p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#17251F]/60">
              <span>Terverifikasi & Ber-QR</span>
              <CheckCircle2 className="w-4 h-4 text-[#087443]" />
            </div>
            <p className="font-display font-extrabold text-3xl text-[#087443] mt-2 tabular-nums">
              {verifiedDels.length}
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-[#087443]/12 p-5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#17251F]/60">
              <span>Status Berkas Organisasi</span>
              <Clock className="w-4 h-4 text-[#D9A928]" />
            </div>
            <p className="font-display font-bold text-lg text-[#17251F] mt-3 capitalize">
              {currentReg ? currentReg.status : 'Belum Diajukan'}
            </p>
          </div>
        </div>

        {activeViewRole === 'delegasi' && delegates[0] ? (
          <DigitalIdCard delegate={delegates[0]} />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => setSection('pac_registration')}
              className="bg-white rounded-2xl border border-[#087443]/12 p-6 text-left hover:border-[#087443]/40 transition-colors cursor-pointer"
            >
              <FileCheck2 className="w-6 h-6 text-[#087443] mb-3" />
              <h3 className="font-display font-bold text-base text-[#17251F]">
                Lengkapi Berkas Mandat &amp; SP
              </h3>
              <p className="text-xs text-[#17251F]/65 mt-1">
                Unggah Surat Mandat Resmi dan SP / Surat Pengesahan langsung ke Drive Pusat Panitia
                untuk verifikasi.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setSection('my_card')}
              className="bg-white rounded-2xl border border-[#087443]/12 p-6 text-left hover:border-[#087443]/40 transition-colors cursor-pointer"
            >
              <IdCard className="w-6 h-6 text-[#D9A928] mb-3" />
              <h3 className="font-display font-bold text-base text-[#17251F]">
                Unduh Kartu Peserta Digital
              </h3>
              <p className="text-xs text-[#17251F]/65 mt-1">
                Cetak atau simpan kartu peserta digital beserta QR Code resmi Konfercab XII.
              </p>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <DashboardLayout
      activeSection={section}
      onSelectSection={setSection}
      onBackToLanding={onBackToLanding}
    >
      {renderContent()}
    </DashboardLayout>
  );
};
