import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  Menu,
  Phone,
  QrCode,
  ScanLine,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { KonfercabLogo } from '../components/KonfercabLogo';
import { useAuth } from '../context/AuthContext';
import {
  AgendaItem,
  AnnouncementItem,
  ConferenceDocument,
  SystemSettings,
} from '../types';

interface LandingPageProps {
  onNavigateLogin: (mode?: 'login' | 'register') => void;
  onNavigateDashboard: () => void;
}

type InfoTab =
  | 'penyelenggaraan'
  | 'jadwal'
  | 'tata_tertib'
  | 'persyaratan'
  | 'pengumuman'
  | 'dokumen';

const DEFAULT_SETTINGS: SystemSettings = {
  registrationStatus: 'open',
  registrationDeadline: 'Belum ditetapkan oleh panitia',
  eventDateLabel: 'Jadwal resmi diumumkan oleh Panitia PC IPNU Kab. Majalengka',
  eventLocation: 'Kabupaten Majalengka, Jawa Barat',
  themeTitle: 'Konferensi Cabang XII Pimpinan Cabang Ikatan Pelajar Nahdlatul Ulama Kabupaten Majalengka',
  contactWhatsapp: 'Hubungi Sekretariat PC IPNU Majalengka',
  contactEmail: 'konfercab.ipnumjl@gmail.com',
  updatedByUid: 'system',
};

const REGISTRATION_STEPS = [
  {
    number: '01',
    title: 'Registrasi Akun',
    description: 'Pimpinan PAC, PK, atau PR membuat akun resmi dan melengkapi profil organisasi.',
    icon: UserPlus,
  },
  {
    number: '02',
    title: 'Pendaftaran Delegasi',
    description: 'Mendaftarkan maksimal 3 delegasi Peserta Penuh serta mengunggah Surat Mandat Resmi dan SP / Surat Pengesahan.',
    icon: FileText,
  },
  {
    number: '03',
    title: 'Verifikasi Panitia',
    description: 'Tim verifikasi panitia memeriksa keabsahan berkas organisasi dan kelengkapan identitas peserta.',
    icon: ClipboardCheck,
  },
  {
    number: '04',
    title: 'Penerbitan Identitas Digital',
    description: 'Peserta terverifikasi memperoleh kartu peserta digital dan QR Code resmi untuk absensi.',
    icon: QrCode,
  },
];

const SYSTEM_FEATURES = [
  {
    title: 'Pendaftaran Terintegrasi',
    description: 'Alur registrasi terpadu bagi PAC, Komisariat, Ranting, hingga utusan delegasi se-Majalengka.',
    icon: UserPlus,
  },
  {
    title: 'Manajemen Delegasi',
    description: 'Pengelolaan biodata, foto peserta ke Drive Pusat Panitia, dan kuota maksimal 3 Peserta Penuh per organisasi.',
    icon: Users,
  },
  {
    title: 'Verifikasi Data Peserta',
    description: 'Pemeriksaan Surat Mandat Resmi, SP / Surat Pengesahan, dan validasi berkas peserta oleh panitia.',
    icon: ShieldCheck,
  },
  {
    title: 'Identitas Digital QR Code',
    description: 'Penerbitan kartu peserta digital resmi dilengkapi QR Code unik untuk validasi identitas.',
    icon: QrCode,
  },
  {
    title: 'Absensi Digital',
    description: 'Pemindaian QR Code per sesi sidang dengan pencegahan otomatis terhadap absensi ganda.',
    icon: ScanLine,
  },
  {
    title: 'Manajemen Agenda',
    description: 'Pengaturan jadwal pembukaan, sidang pleno, sidang komisi, hingga pemilihan secara terpusat.',
    icon: Calendar,
  },
  {
    title: 'Monitoring Peserta',
    description: 'Visualisasi data real-time sebaran delegasi per PAC dan tingkat kehadiran pada setiap sidang.',
    icon: UserCheck,
  },
  {
    title: 'Manajemen Panitia',
    description: 'Pengaturan hak akses berbasis peran untuk Super Admin, Panitia, PAC, dan Delegasi.',
    icon: FileCheck2,
  },
];

const GUIDE_TIMELINE = [
  { step: '01', title: 'Membuat akun', detail: 'Daftarkan akun resmi kepengurusan (PAC, PK, atau PR) lalu lakukan verifikasi email.' },
  { step: '02', title: 'Melengkapi identitas organisasi', detail: 'Isi nama PAC/PK/PR, nama ketua, sekretaris, serta kontak aktif pimpinan.' },
  { step: '03', title: 'Mendaftarkan delegasi', detail: 'Daftarkan maksimal 3 delegasi Peserta Penuh beserta foto peserta yang otomatis terkumpul di Drive Pusat Panitia.' },
  { step: '04', title: 'Mengunggah dokumen persyaratan', detail: 'Unggah langsung berkas persyaratan berupa Surat Mandat Resmi dan SP / Surat Pengesahan ke Drive Pusat Panitia.' },
  { step: '05', title: 'Menunggu verifikasi panitia', detail: 'Pantau status pemeriksaan panitia secara langsung melalui dashboard organisasi.' },
  { step: '06', title: 'Mendapatkan kartu peserta digital', detail: 'Unduh dan cetak kartu peserta digital ber-QR Code setelah status dinyatakan terverifikasi.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateLogin,
  onNavigateDashboard,
}) => {
  const { firebaseUser } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeInfoTab, setActiveInfoTab] = useState<InfoTab>('penyelenggaraan');
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [agendas, setAgendas] = useState<AgendaItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [documents, setDocuments] = useState<ConferenceDocument[]>([]);
  const [loadingInfo, setLoadingInfo] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadPublicInfo() {
      setLoadingInfo(true);
      try {
        const [settingSnap, agendaSnap, annSnap, docSnap] = await Promise.all([
          getDoc(doc(db, 'system_settings', 'konfercab_config')),
          getDocs(query(collection(db, 'agendas'), orderBy('order', 'asc'), limit(20))),
          getDocs(query(collection(db, 'announcements'), limit(20))),
          getDocs(query(collection(db, 'documents'), where('accessLevel', '==', 'public'), limit(20))),
        ]);
        if (!active) return;
        if (settingSnap.exists()) {
          setSettings(settingSnap.data() as SystemSettings);
        }
        setAgendas(agendaSnap.docs.map((d) => d.data() as AgendaItem));
        setAnnouncements(annSnap.docs.map((d) => d.data() as AnnouncementItem));
        setDocuments(docSnap.docs.map((d) => d.data() as ConferenceDocument));
      } catch (err) {
        console.warn('Informasi publik menggunakan konfigurasi default:', err);
      } finally {
        if (active) setLoadingInfo(false);
      }
    }
    void loadPublicInfo();
    return () => {
      active = false;
    };
  }, []);

  const statusMeta = {
    open: {
      label: 'Pendaftaran Dibuka',
      description: 'Akun PAC, PK, PR, dan delegasi dapat mengajukan pendaftaran peserta baru.',
      icon: CheckCircle2,
      containerClass: 'border-[#087443]/25 bg-[#087443]/5 text-[#064E35]',
      iconClass: 'text-[#087443]',
    },
    verifying: {
      label: 'Dalam Proses Verifikasi',
      description: 'Pengajuan berkas sedang diperiksa oleh tim verifikasi Panitia Konfercab XII.',
      icon: Clock,
      containerClass: 'border-[#D9A928]/40 bg-[#D9A928]/10 text-[#6B4F08]',
      iconClass: 'text-[#D9A928]',
    },
    closed: {
      label: 'Pendaftaran Ditutup',
      description: 'Periode pengajuan delegasi baru telah selesai sesuai jadwal panitia.',
      icon: Lock,
      containerClass: 'border-red-200 bg-red-50 text-red-900',
      iconClass: 'text-red-600',
    },
  }[settings.registrationStatus || 'open'];

  const StatusIcon = statusMeta.icon;

  const filteredAnnouncements = (category: AnnouncementItem['category']) =>
    announcements.filter((a) => a.category === category);

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F8F6] text-[#17251F]">
      {/* TOP BAR CONTRACT: 3 Zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#087443]/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Logo + Single-line Title */}
          <a
            href="#beranda"
            className="flex items-center gap-3 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#087443] rounded-lg"
          >
            <KonfercabLogo size="sm" />
            <span className="font-display font-bold text-base sm:text-lg tracking-tight text-[#064E35] whitespace-nowrap shrink-0">
              SIK Konfercab XII
            </span>
          </a>

          {/* Zone 2: 4 Clean Single-line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#17251F]/75">
            <a
              href="#beranda"
              className="hover:text-[#087443] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#087443]"
            >
              Beranda
            </a>
            <a
              href="#panduan"
              className="hover:text-[#087443] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#087443]"
            >
              Panduan
            </a>
            <a
              href="#informasi"
              className="hover:text-[#087443] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#087443]"
            >
              Informasi
            </a>
            <a
              href="#kontak"
              className="hover:text-[#087443] transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#087443]"
            >
              Kontak
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action + Mobile Menu Button */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => (firebaseUser ? onNavigateDashboard() : onNavigateLogin('login'))}
              className="hidden sm:inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              {firebaseUser ? 'Buka Dashboard' : 'Masuk Akun'}
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2.5 rounded-xl border border-[#087443]/15 text-[#17251F] hover:bg-[#F5F8F6] cursor-pointer"
              aria-label="Toggle Menu Navigasi"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-white border-t border-[#087443]/10 px-4 py-4 space-y-2">
            <a
              href="#beranda"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-[#17251F] hover:bg-[#F5F8F6]"
            >
              Beranda
            </a>
            <a
              href="#panduan"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-[#17251F] hover:bg-[#F5F8F6]"
            >
              Panduan
            </a>
            <a
              href="#informasi"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-[#17251F] hover:bg-[#F5F8F6]"
            >
              Informasi
            </a>
            <a
              href="#kontak"
              onClick={() => setMobileMenuOpen(false)}
              className="block px-3 py-2.5 rounded-lg text-sm font-medium text-[#17251F] hover:bg-[#F5F8F6]"
            >
              Kontak
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                if (firebaseUser) onNavigateDashboard();
                else onNavigateLogin('login');
              }}
              className="w-full mt-2 px-4 py-3 rounded-xl bg-[#087443] text-white text-sm font-semibold text-center cursor-pointer"
            >
              {firebaseUser ? 'Buka Dashboard' : 'Masuk Akun'}
            </button>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* 1. HERO SECTION */}
        <section
          id="beranda"
          className="relative overflow-hidden bg-gradient-to-br from-white via-[#F5F8F6] to-[#EAF3EE] border-b border-[#087443]/10"
        >
          {/* Subtle emerald and gold geometric abstract accents */}
          <div
            aria-hidden="true"
            className="absolute -top-32 -right-32 w-[520px] h-[520px] rounded-full bg-gradient-to-br from-[#0B8F58]/10 via-[#D9A928]/10 to-transparent blur-3xl pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute -bottom-32 -left-24 w-[420px] h-[420px] rounded-full bg-gradient-to-tr from-[#064E35]/10 via-[#087443]/5 to-transparent blur-3xl pointer-events-none"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
              {/* Left Column */}
              <div className="lg:col-span-7 space-y-6">
                <p className="text-xs font-bold tracking-[0.18em] uppercase text-[#087443]">
                  SISTEM INFORMASI RESMI
                </p>

                <h1 className="font-display font-extrabold text-[#064E35] text-3xl sm:text-5xl lg:text-[54px] leading-[1.1] tracking-tight text-balance">
                  KONFERENSI CABANG XII IPNU
                </h1>

                <p className="text-lg sm:text-xl font-semibold text-[#17251F]">
                  Pimpinan Cabang Ikatan Pelajar Nahdlatul Ulama Kabupaten Majalengka
                </p>

                <p className="text-base text-[#17251F]/75 leading-relaxed max-w-2xl">
                  Platform digital terintegrasi untuk mendukung penyelenggaraan Konferensi Cabang
                  XII IPNU Kabupaten Majalengka melalui sistem pendaftaran peserta, administrasi
                  delegasi, verifikasi, absensi digital, dan pengelolaan kegiatan secara modern,
                  transparan, serta akuntabel.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => (firebaseUser ? onNavigateDashboard() : onNavigateLogin('register'))}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-[#087443] text-white font-semibold text-sm hover:bg-[#064E35] transition-colors shadow-sm cursor-pointer whitespace-nowrap"
                  >
                    Daftar Sekarang
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => (firebaseUser ? onNavigateDashboard() : onNavigateLogin('login'))}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl bg-white border border-[#087443]/25 text-[#064E35] font-semibold text-sm hover:border-[#087443] hover:bg-[#F5F8F6] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {firebaseUser ? 'Masuk ke Dashboard' : 'Masuk Akun'}
                  </button>
                </div>
              </div>

              {/* Right Column: Official Logo Showcase + Live Conference Overview */}
              <div className="lg:col-span-5">
                <div className="relative bg-white rounded-3xl border border-[#087443]/15 p-8 shadow-sm">
                  <div className="absolute top-0 right-0 left-0 h-1.5 rounded-t-3xl bg-gradient-to-r from-[#064E35] via-[#0B8F58] to-[#D9A928]" />

                  <div className="flex flex-col items-center text-center py-6 border-b border-[#087443]/10">
                    <KonfercabLogo size="hero" />
                    <p className="mt-4 text-xs font-medium text-[#17251F]/60">
                      Identitas Resmi Konferensi Cabang XII · PC IPNU Kab. Majalengka
                    </p>
                  </div>

                  <div className="pt-6 space-y-4">
                    <div className="flex items-start gap-3">
                      <Calendar className="w-4 h-4 text-[#087443] shrink-0 mt-1" />
                      <div>
                        <p className="text-xs text-[#17251F]/55">Jadwal Penyelenggaraan</p>
                        <p className="text-sm font-semibold text-[#17251F]">{settings.eventDateLabel}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <MapPin className="w-4 h-4 text-[#D9A928] shrink-0 mt-1" />
                      <div>
                        <p className="text-xs text-[#17251F]/55">Lokasi Kegiatan</p>
                        <p className="text-sm font-semibold text-[#17251F]">{settings.eventLocation}</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. SECTION PENDAFTARAN DELEGASI */}
        <section className="py-16 lg:py-20 bg-white border-b border-[#087443]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
              <div className="max-w-2xl">
                <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#087443] mb-2">
                  Alur Pendaftaran Resmi
                </p>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#17251F] tracking-tight">
                  Pendaftaran Delegasi Konfercab XII
                </h2>
                <p className="text-sm sm:text-base text-[#17251F]/70 mt-3 leading-relaxed">
                  Mulai proses pendaftaran delegasi melalui akun pimpinan wilayah atau kepengurusan
                  yang telah terdaftar.
                </p>
              </div>

              {/* Dynamic Status from Firestore system_settings */}
              <div
                className={`rounded-2xl border px-5 py-4 flex items-start gap-3.5 max-w-md ${statusMeta.containerClass}`}
              >
                <StatusIcon className={`w-5 h-5 shrink-0 mt-0.5 ${statusMeta.iconClass}`} />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider opacity-75">
                    Status Pendaftaran Saat Ini
                  </p>
                  <p className="text-sm font-bold mt-0.5">{statusMeta.label}</p>
                  <p className="text-xs opacity-80 mt-1 leading-relaxed">{statusMeta.description}</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {REGISTRATION_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.number}
                    className="group bg-[#F5F8F6] rounded-2xl border border-[#087443]/12 p-6 hover:border-[#087443]/35 hover:bg-white transition-all duration-200"
                  >
                    <div className="flex items-center justify-between mb-5">
                      <div className="w-11 h-11 rounded-xl bg-white border border-[#087443]/15 text-[#087443] flex items-center justify-center group-hover:bg-[#087443] group-hover:text-white transition-colors">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-sm font-bold text-[#D9A928] tabular-nums">
                        {item.number}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-lg text-[#17251F] mb-2">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[#17251F]/70 leading-relaxed">{item.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 3. SECTION FITUR SISTEM */}
        <section className="py-16 lg:py-20 bg-[#F5F8F6] border-b border-[#087443]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#087443] mb-2">
                Kapabilitas Platform
              </p>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#17251F] tracking-tight">
                Fitur Utama Sistem Informasi Konfercab XII
              </h2>
              <p className="text-sm sm:text-base text-[#17251F]/70 mt-3 leading-relaxed">
                Dirancang khusus untuk tata kelola persidangan, administrasi utusan, dan pengawasan
                kehadiran di lingkungan PC IPNU Kabupaten Majalengka.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {SYSTEM_FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="bg-white rounded-2xl border border-[#087443]/12 p-6 hover:-translate-y-0.5 hover:border-[#087443]/35 transition-all duration-200"
                  >
                    <div className="w-10 h-10 rounded-xl bg-[#087443]/8 text-[#087443] flex items-center justify-center mb-4">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-display font-bold text-base text-[#17251F] mb-2">
                      {feat.title}
                    </h3>
                    <p className="text-sm text-[#17251F]/70 leading-relaxed">{feat.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 4. SECTION PANDUAN PESERTA */}
        <section id="panduan" className="py-16 lg:py-20 bg-white border-b border-[#087443]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
              <div className="lg:col-span-4 lg:sticky lg:top-24">
                <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#087443] mb-2">
                  Panduan Langkah Demi Langkah
                </p>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#17251F] tracking-tight">
                  Panduan Peserta & Pimpinan Delegasi
                </h2>
                <p className="text-sm sm:text-base text-[#17251F]/70 mt-3 leading-relaxed">
                  Ikuti enam tahapan berikut agar proses pendaftaran hingga penerbitan kartu peserta
                  digital berjalan lancar.
                </p>
                <button
                  type="button"
                  onClick={() => (firebaseUser ? onNavigateDashboard() : onNavigateLogin('register'))}
                  className="mt-6 inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer"
                >
                  Mulai Registrasi Sekarang
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="lg:col-span-8">
                <div className="divide-y divide-[#087443]/10 border border-[#087443]/12 rounded-2xl bg-[#F5F8F6]">
                  {GUIDE_TIMELINE.map((item) => (
                    <div key={item.step} className="p-6 flex items-start gap-5">
                      <div className="w-10 h-10 rounded-xl bg-[#064E35] text-[#F5C542] font-mono font-bold text-sm flex items-center justify-center shrink-0 tabular-nums">
                        {item.step}
                      </div>
                      <div>
                        <h3 className="font-display font-bold text-base text-[#17251F]">
                          {item.title}
                        </h3>
                        <p className="text-sm text-[#17251F]/70 mt-1 leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. SECTION INFORMASI KONFERCAB */}
        <section id="informasi" className="py-16 lg:py-20 bg-[#F5F8F6] border-b border-[#087443]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
              <div>
                <p className="text-xs font-bold tracking-[0.14em] uppercase text-[#087443] mb-2">
                  Pusat Informasi Resmi
                </p>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-[#17251F] tracking-tight">
                  Informasi Konferensi Cabang XII
                </h2>
              </div>
              <p className="text-xs text-[#17251F]/60">
                Diperbarui secara langsung oleh Administrator & Panitia Konfercab XII
              </p>
            </div>

            {/* Interactive Tab Bar */}
            <div className="flex flex-wrap gap-1.5 p-1.5 bg-white border border-[#087443]/12 rounded-xl mb-8">
              {(
                [
                  ['penyelenggaraan', 'Penyelenggaraan'],
                  ['jadwal', 'Jadwal Kegiatan'],
                  ['tata_tertib', 'Tata Tertib'],
                  ['persyaratan', 'Persyaratan'],
                  ['pengumuman', 'Pengumuman Resmi'],
                  ['dokumen', 'Dokumen Konferensi'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveInfoTab(key)}
                  className={`px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    activeInfoTab === key
                      ? 'bg-[#087443] text-white'
                      : 'text-[#17251F]/70 hover:text-[#064E35] hover:bg-[#F5F8F6]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Tab Content */}
            <div className="bg-white rounded-2xl border border-[#087443]/12 p-6 sm:p-8">
              {loadingInfo ? (
                <div className="space-y-4 animate-pulse">
                  <div className="h-5 bg-[#F5F8F6] rounded w-1/3" />
                  <div className="h-4 bg-[#F5F8F6] rounded w-2/3" />
                  <div className="h-24 bg-[#F5F8F6] rounded w-full" />
                </div>
              ) : activeInfoTab === 'penyelenggaraan' ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    <h3 className="font-display font-bold text-xl text-[#064E35]">
                      Informasi Penyelenggaraan
                    </h3>
                    <p className="text-sm text-[#17251F]/75 leading-relaxed">
                      {settings.themeTitle}
                    </p>
                    <div className="pt-2 space-y-3 border-t border-[#087443]/10 text-sm">
                      <div className="flex justify-between gap-4">
                        <span className="text-[#17251F]/60">Tanggal Pelaksanaan</span>
                        <span className="font-semibold text-right">{settings.eventDateLabel}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-[#17251F]/60">Lokasi Kegiatan</span>
                        <span className="font-semibold text-right">{settings.eventLocation}</span>
                      </div>
                      <div className="flex justify-between gap-4">
                        <span className="text-[#17251F]/60">Batas Pendaftaran</span>
                        <span className="font-semibold text-right">
                          {settings.registrationDeadline || 'Mengikuti pengumuman panitia'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="bg-[#F5F8F6] rounded-xl p-6 border border-[#087443]/10 flex flex-col justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#087443]">
                        Status Pendaftaran
                      </p>
                      <p className="font-display font-bold text-lg text-[#17251F] mt-1">
                        {statusMeta.label}
                      </p>
                      <p className="text-sm text-[#17251F]/70 mt-2 leading-relaxed">
                        {statusMeta.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => (firebaseUser ? onNavigateDashboard() : onNavigateLogin('login'))}
                      className="mt-6 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer"
                    >
                      Akses Portal Pendaftaran
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : activeInfoTab === 'jadwal' ? (
                agendas.length === 0 ? (
                  <EmptyInfoState
                    title="Jadwal Kegiatan Belum Diterbitkan"
                    description="Panitia Konfercab XII belum menambahkan agenda kegiatan resmi ke sistem."
                  />
                ) : (
                  <div className="divide-y divide-[#087443]/10">
                    {agendas.map((ag) => (
                      <div key={ag.id} className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#087443] font-semibold">
                            <span>{ag.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{ag.dateLabel}</span>
                          </div>
                          <h4 className="font-display font-bold text-base text-[#17251F] mt-1">
                            {ag.title}
                          </h4>
                          {ag.description && (
                            <p className="text-sm text-[#17251F]/70 mt-1">{ag.description}</p>
                          )}
                        </div>
                        <div className="sm:text-right shrink-0">
                          <p className="font-mono text-sm font-semibold text-[#064E35] tabular-nums">
                            {ag.startTime} – {ag.endTime} WIB
                          </p>
                          <p className="text-xs text-[#17251F]/60 mt-0.5">{ag.location}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : activeInfoTab === 'tata_tertib' || activeInfoTab === 'persyaratan' || activeInfoTab === 'pengumuman' ? (
                (() => {
                  const targetCat: AnnouncementItem['category'] =
                    activeInfoTab === 'tata_tertib'
                      ? 'Tata Tertib'
                      : activeInfoTab === 'persyaratan'
                        ? 'Persyaratan'
                        : 'Pengumuman Resmi';
                  const list = filteredAnnouncements(targetCat);
                  if (list.length === 0) {
                    return (
                      <EmptyInfoState
                        title={`Belum Ada ${targetCat}`}
                        description={`Informasi ${targetCat.toLowerCase()} akan ditampilkan di sini setelah diterbitkan oleh administrator.`}
                      />
                    );
                  }
                  return (
                    <div className="space-y-5">
                      {list.map((item) => (
                        <article
                          key={item.id}
                          className="p-5 rounded-xl bg-[#F5F8F6] border border-[#087443]/10"
                        >
                          <div className="flex items-center gap-2 text-xs text-[#087443] font-semibold mb-1.5">
                            <Megaphone className="w-3.5 h-3.5" />
                            <span>{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.authorName}</span>
                          </div>
                          <h4 className="font-display font-bold text-lg text-[#17251F]">
                            {item.title}
                          </h4>
                          <p className="text-sm text-[#17251F]/80 mt-2 leading-relaxed whitespace-pre-line">
                            {item.content}
                          </p>
                        </article>
                      ))}
                    </div>
                  );
                })()
              ) : documents.length === 0 ? (
                <EmptyInfoState
                  title="Dokumen Konferensi Belum Tersedia"
                  description="Materi persidangan, tata tertib, dan surat edaran akan tersedia untuk diunduh setelah diunggah oleh administrator."
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {documents.map((docItem) => (
                    <div
                      key={docItem.id}
                      className="p-5 rounded-xl bg-[#F5F8F6] border border-[#087443]/12 flex items-start justify-between gap-4"
                    >
                      <div>
                        <p className="text-xs font-semibold text-[#087443]">
                          {docItem.category}
                          {docItem.fileSizeLabel ? ` · ${docItem.fileSizeLabel}` : ''}
                        </p>
                        <h4 className="font-display font-bold text-base text-[#17251F] mt-1">
                          {docItem.title}
                        </h4>
                        {docItem.description && (
                          <p className="text-xs text-[#17251F]/65 mt-1">{docItem.description}</p>
                        )}
                      </div>
                      <a
                        href={docItem.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-[#087443]/20 text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Unduh
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION KONTAK */}
        <section id="kontak" className="py-16 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-3xl bg-gradient-to-br from-[#064E35] to-[#087443] text-white p-8 sm:p-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-3">
                <p className="text-xs font-bold tracking-[0.16em] uppercase text-[#F5C542]">
                  Sekretariat & Layanan Panitia
                </p>
                <h2 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">
                  Butuh Bantuan Administrasi Delegasi?
                </h2>
                <p className="text-sm sm:text-base text-white/80 leading-relaxed max-w-xl">
                  Hubungi Panitia Pelaksana Konferensi Cabang XII PC IPNU Kabupaten Majalengka untuk
                  konsultasi pendaftaran akun PAC, PK, PR, dan verifikasi berkas.
                </p>
              </div>
              <div className="lg:col-span-5 space-y-3 text-sm">
                <div className="flex items-center gap-3 bg-white/10 rounded-xl px-4 py-3 border border-white/10">
                  <Mail className="w-4 h-4 text-[#F5C542] shrink-0" />
                  <span className="truncate">{settings.contactEmail}</span>
                </div>
                <div className="flex items-center gap-3 bg-white/10 rounded-xl px-4 py-3 border border-white/10">
                  <Phone className="w-4 h-4 text-[#F5C542] shrink-0" />
                  <span>{settings.contactWhatsapp}</span>
                </div>
                <div className="flex items-center gap-3 bg-white/10 rounded-xl px-4 py-3 border border-white/10">
                  <MapPin className="w-4 h-4 text-[#F5C542] shrink-0" />
                  <span>Kabupaten Majalengka, Jawa Barat</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 6. FOOTER */}
      <footer className="bg-[#064E35] text-white border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 pb-8 border-b border-white/15">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <KonfercabLogo variant="on-dark" size="sm" />
              <div>
                <p className="font-display font-bold text-base tracking-wide text-white">
                  SIK KONFERCAB XII IPNU MAJALENGKA
                </p>
                <p className="text-xs text-white/75 mt-0.5">
                  Sistem Informasi Konferensi Cabang XII PC IPNU Kabupaten Majalengka.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-6 text-xs text-white/80">
              <a href="#beranda" className="hover:text-[#F5C542] transition-colors">
                Beranda
              </a>
              <a href="#panduan" className="hover:text-[#F5C542] transition-colors">
                Panduan
              </a>
              <a href="#informasi" className="hover:text-[#F5C542] transition-colors">
                Informasi
              </a>
              <a href="#kontak" className="hover:text-[#F5C542] transition-colors">
                Kontak
              </a>
            </div>
          </div>
          <div className="pt-6 text-xs text-white/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p>Copyright © 2026 Konfercab XII IPNU Kabupaten Majalengka.</p>
            <p>Pimpinan Cabang Ikatan Pelajar Nahdlatul Ulama Kabupaten Majalengka</p>
          </div>
        </div>
      </footer>
    </div>
  );
};

const EmptyInfoState: React.FC<{ title: string; description: string }> = ({
  title,
  description,
}) => (
  <div className="py-12 text-center max-w-md mx-auto">
    <div className="w-12 h-12 rounded-xl bg-[#F5F8F6] text-[#087443] flex items-center justify-center mx-auto mb-4">
      <FileText className="w-6 h-6" />
    </div>
    <h4 className="font-display font-bold text-base text-[#17251F]">{title}</h4>
    <p className="text-sm text-[#17251F]/65 mt-1.5 leading-relaxed">{description}</p>
  </div>
);
