export type UserRole = 'super_admin' | 'panitia' | 'pac' | 'pk' | 'pr' | 'delegasi';

export type TingkatKepengurusan = 'PC' | 'PAC' | 'PK' | 'PR' | 'Panitia' | 'Delegasi';

export type AccountStatus = 'active' | 'pending' | 'suspended';

export type RegistrationStatusMode = 'open' | 'closed' | 'verifying';

export type VerificationStatus = 'draft' | 'submitted' | 'in_review' | 'verified' | 'rejected';

export type RegistrationDocStatus = 'pending' | 'in_review' | 'approved' | 'rejected';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  username: string;
  role: UserRole;
  tingkatKepengurusan: TingkatKepengurusan;
  wilayah: string;
  organizationId?: string;
  organizationName?: string;
  phone?: string;
  status: AccountStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  ownerUid: string;
  name: string;
  type: 'PAC' | 'PK' | 'PR';
  kabupaten: string;
  kecamatan?: string;
  ketuaName: string;
  sekretarisName: string;
  phone: string;
  email: string;
  status: 'pending' | 'verified' | 'active';
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Delegate {
  id: string;
  ownerUid: string;
  organizationId: string;
  organizationName: string;
  registrationId?: string;
  fullName: string;
  nik?: string;
  birthPlace: string;
  birthDate: string;
  gender: 'L' | 'P';
  address: string;
  whatsapp: string;
  email: string;
  jabatan: string;
  asalPac: string;
  delegateStatus: 'Peserta Penuh' | 'Peserta Peninjau' | 'Utusan';
  photoUrl?: string;
  registrationNumber?: string;
  qrToken?: string;
  verificationStatus: VerificationStatus;
  verificationNote?: string;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Registration {
  id: string;
  ownerUid: string;
  organizationId: string;
  organizationName: string;
  kabupaten: string;
  ketuaPac: string;
  sekretarisPac: string;
  contactPhone: string;
  contactEmail: string;
  delegateCount: number;
  mandatDocUrl?: string;
  mandatFileName?: string;
  rekomendasiDocUrl?: string;
  rekomendasiFileName?: string;
  otherDocUrl?: string;
  otherFileName?: string;
  status: RegistrationDocStatus;
  notes?: string;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VerificationRecord {
  id: string;
  targetType: 'delegate' | 'registration';
  targetId: string;
  targetName: string;
  organizationName?: string;
  verifierUid: string;
  verifierName: string;
  decision: 'in_review' | 'verified' | 'rejected';
  notes?: string;
  checklistMandat: boolean;
  checklistRekomendasi: boolean;
  checklistBiodata: boolean;
  createdAt?: unknown;
}

export interface AttendanceRecord {
  id: string;
  delegateId: string;
  ownerUid: string;
  delegateEmail?: string;
  delegateName: string;
  registrationNumber: string;
  organizationName: string;
  sessionId: string;
  sessionTitle: string;
  scannedByUid: string;
  scannedByName: string;
  method: 'qr_scan' | 'manual';
  status: 'hadir';
  scannedAt?: unknown;
}

export interface AgendaItem {
  id: string;
  title: string;
  description?: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  location: string;
  speakerOrLead?: string;
  category: 'Pembukaan' | 'Sidang Pleno' | 'Sidang Komisi' | 'Pemilihan' | 'Lainnya';
  order: number;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  summary: string;
  content: string;
  category: 'Pengumuman Resmi' | 'Tata Tertib' | 'Persyaratan' | 'Informasi Penyelenggaraan';
  authorName: string;
  isPinned: boolean;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConferenceDocument {
  id: string;
  title: string;
  description?: string;
  category: 'Materi Sidang' | 'Tata Tertib' | 'Administrasi' | 'Panduan';
  fileUrl: string;
  fileSizeLabel?: string;
  accessLevel: 'public' | 'participants';
  uploadedByUid: string;
  isDemo?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId?: string;
  details: string;
  createdAt?: unknown;
}

export interface SystemSettings {
  registrationStatus: RegistrationStatusMode;
  registrationDeadline?: string;
  eventDateLabel: string;
  eventLocation: string;
  themeTitle: string;
  contactWhatsapp: string;
  contactEmail: string;
  centralDriveScriptUrl?: string;
  updatedByUid: string;
  updatedAt?: unknown;
}

export type CentralFileCategory = 'foto_peserta' | 'surat_mandat' | 'surat_pengesahan';

export interface CentralFile {
  id: string;
  ownerUid: string;
  uploaderEmail?: string;
  organizationId?: string;
  organizationName: string;
  delegateName?: string;
  category: CentralFileCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  driveFileId?: string;
  driveUrl?: string;
  driveSynced: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const MAX_DELEGATES_PER_ORG = 3;

export const FIELD_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MAX: 120,
  ORG_NAME_MAX: 160,
  FULL_NAME_MAX: 140,
  ADDRESS_MAX: 300,
  EMAIL_MAX: 200,
  PHONE_MAX: 32,
  URL_MAX: 1000,
  NOTES_MAX: 500,
} as const;

export const KECAMATAN_MAJALENGKA = [
  'PAC IPNU Kec. Majalengka',
  'PAC IPNU Kec. Kadipaten',
  'PAC IPNU Kec. Jatiwangi',
  'PAC IPNU Kec. Dawuan',
  'PAC IPNU Kec. Kasokandel',
  'PAC IPNU Kec. Panyingkiran',
  'PAC IPNU Kec. Cigasong',
  'PAC IPNU Kec. Sukahaji',
  'PAC IPNU Kec. Sindang',
  'PAC IPNU Kec. Rajagaluh',
  'PAC IPNU Kec. Sindangwangi',
  'PAC IPNU Kec. Leuwimunding',
  'PAC IPNU Kec. Palasah',
  'PAC IPNU Kec. Sumberjaya',
  'PAC IPNU Kec. Ligung',
  'PAC IPNU Kec. Jatitujuh',
  'PAC IPNU Kec. Kertajati',
  'PAC IPNU Kec. Maja',
  'PAC IPNU Kec. Argapura',
  'PAC IPNU Kec. Banjaran',
  'PAC IPNU Kec. Talaga',
  'PAC IPNU Kec. Cikijing',
  'PAC IPNU Kec. Cingambul',
  'PAC IPNU Kec. Bantarujeg',
  'PAC IPNU Kec. Lemahsugih',
  'PAC IPNU Kec. Malausma',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Administrator',
  panitia: 'Panitia Konfercab',
  pac: 'Pimpinan Anak Cabang (PAC)',
  pk: 'Pimpinan Komisariat (PK)',
  pr: 'Pimpinan Ranting (PR)',
  delegasi: 'Delegasi Peserta',
};
