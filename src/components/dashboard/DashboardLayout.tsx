import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  Calendar,
  ClipboardCheck,
  FileCheck2,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  Home,
  IdCard,
  LogOut,
  Megaphone,
  Menu,
  QrCode,
  ScanLine,
  Settings,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { KonfercabLogo } from '../KonfercabLogo';
import { useAuth } from '../../context/AuthContext';
import { ROLE_LABELS, UserRole } from '../../types';

export type DashboardSectionId =
  | 'overview'
  | 'accounts'
  | 'committee'
  | 'organizations'
  | 'delegates'
  | 'verification'
  | 'central_drive'
  | 'qr_scanner'
  | 'attendance'
  | 'agendas'
  | 'announcements'
  | 'documents'
  | 'reports'
  | 'settings'
  | 'audit_logs'
  | 'pac_profile'
  | 'pac_registration'
  | 'my_card'
  | 'my_profile'
  | 'my_attendance'
  | 'conference_info';

interface NavItem {
  id: DashboardSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface DashboardLayoutProps {
  activeSection: DashboardSectionId;
  onSelectSection: (section: DashboardSectionId) => void;
  onBackToLanding: () => void;
  children: React.ReactNode;
}

const ROLE_NAV_MAP: Record<UserRole, NavItem[]> = {
  super_admin: [
    { id: 'overview', label: 'Ringkasan Statistik', icon: BarChart3 },
    { id: 'accounts', label: 'Manajemen Akun', icon: Users },
    { id: 'committee', label: 'Manajemen Panitia', icon: Shield },
    { id: 'organizations', label: 'Manajemen PAC/Org', icon: Building2 },
    { id: 'delegates', label: 'Manajemen Delegasi', icon: UserCheck },
    { id: 'verification', label: 'Verifikasi Berkas', icon: ClipboardCheck },
    { id: 'central_drive', label: 'Drive Pusat', icon: HardDrive },
    { id: 'qr_scanner', label: 'Scan QR Absensi', icon: ScanLine },
    { id: 'attendance', label: 'Data Absensi', icon: QrCode },
    { id: 'agendas', label: 'Manajemen Agenda', icon: Calendar },
    { id: 'announcements', label: 'Manajemen Informasi', icon: Megaphone },
    { id: 'documents', label: 'Manajemen Dokumen', icon: FolderOpen },
    { id: 'reports', label: 'Laporan & Ekspor', icon: FileSpreadsheet },
    { id: 'audit_logs', label: 'Audit Log Aktivitas', icon: Activity },
    { id: 'settings', label: 'Pengaturan Sistem', icon: Settings },
  ],
  panitia: [
    { id: 'overview', label: 'Statistik Peserta', icon: BarChart3 },
    { id: 'accounts', label: 'Manajemen Akun', icon: Users },
    { id: 'committee', label: 'Manajemen Panitia', icon: Shield },
    { id: 'organizations', label: 'Manajemen PAC/Org', icon: Building2 },
    { id: 'delegates', label: 'Daftar Delegasi Masuk', icon: UserCheck },
    { id: 'verification', label: 'Verifikasi Dokumen', icon: ClipboardCheck },
    { id: 'central_drive', label: 'Drive Pusat', icon: HardDrive },
    { id: 'qr_scanner', label: 'Pemindaian QR Absensi', icon: ScanLine },
    { id: 'attendance', label: 'Pengelolaan Absensi', icon: QrCode },
    { id: 'agendas', label: 'Jadwal Kegiatan', icon: Calendar },
    { id: 'announcements', label: 'Pengumuman Resmi', icon: Megaphone },
    { id: 'documents', label: 'Dokumen Konferensi', icon: FolderOpen },
    { id: 'reports', label: 'Rekapitulasi & Ekspor', icon: FileSpreadsheet },
  ],
  pac: [
    { id: 'overview', label: 'Ringkasan PAC', icon: BarChart3 },
    { id: 'pac_profile', label: 'Profil Organisasi', icon: Building2 },
    { id: 'pac_registration', label: 'Pendaftaran & Dokumen', icon: FileCheck2 },
    { id: 'delegates', label: 'Data Delegasi PAC', icon: Users },
    { id: 'my_card', label: 'Kartu Peserta Digital', icon: IdCard },
    { id: 'conference_info', label: 'Informasi Konferensi', icon: Calendar },
  ],
  pk: [
    { id: 'overview', label: 'Ringkasan Komisariat', icon: BarChart3 },
    { id: 'pac_profile', label: 'Profil Komisariat', icon: Building2 },
    { id: 'pac_registration', label: 'Pendaftaran & Dokumen', icon: FileCheck2 },
    { id: 'delegates', label: 'Data Delegasi PK', icon: Users },
    { id: 'my_card', label: 'Kartu Peserta Digital', icon: IdCard },
    { id: 'conference_info', label: 'Informasi Konferensi', icon: Calendar },
  ],
  pr: [
    { id: 'overview', label: 'Ringkasan Ranting', icon: BarChart3 },
    { id: 'pac_profile', label: 'Profil Ranting', icon: Building2 },
    { id: 'pac_registration', label: 'Pendaftaran & Dokumen', icon: FileCheck2 },
    { id: 'delegates', label: 'Data Delegasi PR', icon: Users },
    { id: 'my_card', label: 'Kartu Peserta Digital', icon: IdCard },
    { id: 'conference_info', label: 'Informasi Konferensi', icon: Calendar },
  ],
  delegasi: [
    { id: 'overview', label: 'Beranda Peserta', icon: BarChart3 },
    { id: 'my_profile', label: 'Profil & Organisasi', icon: UserCheck },
    { id: 'my_card', label: 'Kartu & QR Code', icon: IdCard },
    { id: 'my_attendance', label: 'Riwayat Absensi', icon: QrCode },
    { id: 'conference_info', label: 'Jadwal & Pengumuman', icon: Calendar },
  ],
};

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  activeSection,
  onSelectSection,
  onBackToLanding,
  children,
}) => {
  const { profile, activeViewRole, setActiveViewRole, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const navItems = ROLE_NAV_MAP[activeViewRole] || ROLE_NAV_MAP.delegasi;
  const activeItem = navItems.find((i) => i.id === activeSection) || navItems[0];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#064E35] text-white">
      <div className="p-5 border-b border-white/10">
        <KonfercabLogo variant="on-dark" size="sm" className="w-full" />
        <p className="text-[11px] font-semibold tracking-wider uppercase text-[#F5C542] mt-3">
          {ROLE_LABELS[activeViewRole]}
        </p>
        <p className="text-xs text-white/80 truncate mt-0.5">{profile?.organizationName || profile?.wilayah}</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id === activeSection;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer text-left ${
                isActive
                  ? 'bg-white text-[#064E35] font-semibold shadow-xs'
                  : 'text-white/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#087443]' : 'text-[#F5C542]'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-2">
        <button
          type="button"
          onClick={onBackToLanding}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-white/85 hover:bg-white/10 transition-colors cursor-pointer"
        >
          <Home className="w-4 h-4 text-[#F5C542]" />
          Lihat Halaman Publik
        </button>
        <button
          type="button"
          onClick={() => void logout()}
          className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-red-200 hover:bg-red-500/20 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Keluar dari Sistem
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F5F8F6] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#17251F]/60"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute top-3 right-3 p-2 rounded-lg text-white/80 hover:text-white bg-black/20 cursor-pointer"
              aria-label="Tutup Menu"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-white border-b border-[#087443]/10 px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-[#087443]/15 text-[#17251F] cursor-pointer"
              aria-label="Buka Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-[#17251F]/55 truncate">
                SIK Konfercab XII / {ROLE_LABELS[activeViewRole]}
              </p>
              <h1 className="font-display font-bold text-base sm:text-lg text-[#17251F] truncate">
                {activeItem?.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {profile?.role === 'super_admin' && (
              <div className="hidden sm:flex items-center gap-2">
                <label className="text-xs font-medium text-[#17251F]/60">Pratinjau Peran:</label>
                <select
                  value={activeViewRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setActiveViewRole(nextRole);
                    onSelectSection('overview');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-[#087443]/20 bg-[#F5F8F6] text-xs font-semibold text-[#064E35] focus:outline-none cursor-pointer"
                >
                  <option value="super_admin">Super Admin</option>
                  <option value="panitia">Panitia</option>
                  <option value="pac">PAC / PK / PR</option>
                  <option value="delegasi">Delegasi</option>
                </select>
              </div>
            )}

            <div className="text-right hidden md:block">
              <p className="text-xs font-semibold text-[#17251F] truncate max-w-[180px]">
                {profile?.displayName}
              </p>
              <p className="text-[11px] text-[#17251F]/55 truncate max-w-[180px]">
                {profile?.email}
              </p>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
