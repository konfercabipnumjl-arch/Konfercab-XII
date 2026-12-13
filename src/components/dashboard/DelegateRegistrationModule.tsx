import React, { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  HardDrive,
  IdCard,
  Image as ImageIcon,
  Lock,
  Plus,
  Trash2,
  Upload,
  UserPlus,
  X,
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
import { uploadToCentralDrive } from '../../lib/centralDrive';
import { downloadBulkDelegateCardsZip, IdCardImageFormat } from '../../lib/idCardExport';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { DigitalIdCard } from './DigitalIdCard';
import {
  CentralFileCategory,
  Delegate,
  FIELD_LIMITS,
  KECAMATAN_MAJALENGKA,
  MAX_DELEGATES_PER_ORG,
  Organization,
  Registration,
  UserRole,
} from '../../types';

interface DelegateRegistrationModuleProps {
  mode: 'pac_profile' | 'pac_registration' | 'delegates' | 'my_card';
  organizations: Organization[];
  registrations: Registration[];
  delegates: Delegate[];
  onReload: () => Promise<void>;
}

const VERIFICATION_LABEL: Record<Delegate['verificationStatus'], { label: string; style: string }> = {
  draft: { label: 'Draf', style: 'text-[#17251F]/70 bg-[#F5F8F6] border-[#17251F]/15' },
  submitted: { label: 'Menunggu Verifikasi', style: 'text-[#6B4F08] bg-[#D9A928]/15 border-[#D9A928]/30' },
  in_review: { label: 'Sedang Diperiksa', style: 'text-blue-800 bg-blue-50 border-blue-200' },
  verified: { label: 'Terverifikasi', style: 'text-[#064E35] bg-[#087443]/10 border-[#087443]/25' },
  rejected: { label: 'Perlu Perbaikan', style: 'text-red-800 bg-red-50 border-red-200' },
};

export const DelegateRegistrationModule: React.FC<DelegateRegistrationModuleProps> = ({
  mode,
  organizations,
  registrations,
  delegates,
  onReload,
}) => {
  const { profile, activeViewRole } = useAuth();
  const { showToast } = useToast();

  const currentOrg = organizations[0];
  const currentReg = registrations[0];

  // Organization + Document Registration Form State
  const [orgName, setOrgName] = useState(
    currentOrg?.name || profile?.organizationName || profile?.wilayah || KECAMATAN_MAJALENGKA[0]
  );
  const [orgType, setOrgType] = useState<Organization['type']>(
    currentOrg?.type || (profile?.tingkatKepengurusan === 'PK' ? 'PK' : profile?.tingkatKepengurusan === 'PR' ? 'PR' : 'PAC')
  );
  const [kabupaten, setKabupaten] = useState(currentOrg?.kabupaten || 'Kabupaten Majalengka');
  const [ketuaName, setKetuaName] = useState(currentOrg?.ketuaName || '');
  const [sekretarisName, setSekretarisName] = useState(currentOrg?.sekretarisName || '');
  const [contactPhone, setContactPhone] = useState(currentOrg?.phone || profile?.phone || '');
  const [contactEmail, setContactEmail] = useState(currentOrg?.email || profile?.email || '');

  const [mandatUrl, setMandatUrl] = useState(currentReg?.mandatDocUrl || '');
  const [mandatFileName, setMandatFileName] = useState(currentReg?.mandatFileName || '');
  const [rekomUrl, setRekomUrl] = useState(currentReg?.rekomendasiDocUrl || '');
  const [rekomFileName, setRekomFileName] = useState(currentReg?.rekomendasiFileName || '');
  const [savingOrg, setSavingOrg] = useState(false);

  // Delegate Form State (all delegates are fixed as Peserta Penuh)
  const [showDelegateForm, setShowDelegateForm] = useState(false);
  const [editingDelegate, setEditingDelegate] = useState<Delegate | null>(null);
  const [fullName, setFullName] = useState('');
  const [nik, setNik] = useState('');
  const [birthPlace, setBirthPlace] = useState('Majalengka');
  const [birthDate, setBirthDate] = useState('');
  const [gender, setGender] = useState<'L' | 'P'>('L');
  const [address, setAddress] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [delEmail, setDelEmail] = useState('');
  const [jabatan, setJabatan] = useState('Anggota / Pengurus');
  const [asalPac, setAsalPac] = useState(orgName);
  const delegateStatus: Delegate['delegateStatus'] = 'Peserta Penuh';
  const [photoUrl, setPhotoUrl] = useState('');
  const [savingDelegate, setSavingDelegate] = useState(false);
  const [uploadingField, setUploadingField] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Delegate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [previewCardDelegate, setPreviewCardDelegate] = useState<Delegate | null>(null);
  const [bulkScope, setBulkScope] = useState<'verified' | 'all'>('verified');
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);

  const isStaff = (['super_admin', 'panitia'] as UserRole[]).includes(activeViewRole);
  const reachedMaxDelegates = !isStaff && delegates.length >= MAX_DELEGATES_PER_ORG;

  const handleBulkCardDownload = async (format: IdCardImageFormat) => {
    const targets =
      bulkScope === 'verified'
        ? delegates.filter((d) => d.verificationStatus === 'verified')
        : delegates;

    if (targets.length === 0) {
      showToast(
        bulkScope === 'verified'
          ? 'Belum ada delegasi berstatus Terverifikasi. Ubah filter ke "Semua Peserta" jika ingin mengunduh semua.'
          : 'Belum ada data delegasi untuk diunduh.',
        'error'
      );
      return;
    }

    setBulkProgress(`Menyiapkan 0 / ${targets.length} kartu...`);
    try {
      const count = await downloadBulkDelegateCardsZip(targets, format, (done, total) => {
        setBulkProgress(`Memproses ${done} / ${total} kartu (${format.toUpperCase()})...`);
      });
      showToast(
        `${count} ID Card peserta (5,4 × 8,5 cm) berhasil diunduh dalam arsip ZIP (${format.toUpperCase()}).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengunduh massal ID Card peserta.',
        'error'
      );
    } finally {
      setBulkProgress(null);
    }
  };

  const docProgressCount =
    (mandatUrl.trim() ? 1 : 0) + (rekomUrl.trim() ? 1 : 0) + (delegates.length > 0 ? 1 : 0);

  const handleFileUpload = async (
    file: File | undefined,
    category: CentralFileCategory,
    onDone: (url: string, name: string) => void
  ) => {
    if (!file) return;
    setUploadingField(category);
    try {
      const uploaded = await uploadToCentralDrive({
        file,
        category,
        organizationId: currentOrg?.id || profile?.organizationId || '',
        organizationName:
          (category === 'foto_peserta' ? asalPac : orgName) ||
          profile?.organizationName ||
          profile?.wilayah ||
          'PAC IPNU Majalengka',
        delegateName: category === 'foto_peserta' ? fullName : undefined,
      });
      onDone(uploaded.url, uploaded.fileName);
      showToast(
        uploaded.driveSynced
          ? `Berkas "${file.name}" berhasil diunggah dan tersimpan ke Google Drive Pusat.`
          : `Berkas "${file.name}" berhasil diunggah ke Drive Pusat Panitia.`,
        'success'
      );
    } catch (err) {
      console.error('Upload Drive Pusat gagal:', err);
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah berkas ke Drive Pusat. Pastikan format JPG/PNG/PDF dan ukuran PDF maks. 4 MB.',
        'error'
      );
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveOrganizationAndRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    if (
      orgName.trim().length < 3 ||
      ketuaName.trim().length < 2 ||
      sekretarisName.trim().length < 2 ||
      contactPhone.trim().length < 6 ||
      !contactEmail.includes('@')
    ) {
      showToast('Lengkapi identitas PAC, Ketua, Sekretaris, Nomor Kontak, dan Email yang valid.', 'error');
      return;
    }

    setSavingOrg(true);
    try {
      const orgId = currentOrg?.id || profile.organizationId || createSafeId('org');
      const orgPayload = {
        id: orgId,
        ownerUid: currentOrg?.ownerUid || profile.uid,
        name: orgName.trim().slice(0, FIELD_LIMITS.ORG_NAME_MAX),
        type: orgType,
        kabupaten: kabupaten.trim().slice(0, 100),
        kecamatan: orgName.replace('PAC IPNU Kec. ', '').slice(0, 100),
        ketuaName: ketuaName.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        sekretarisName: sekretarisName.trim().slice(0, FIELD_LIMITS.DISPLAY_NAME_MAX),
        phone: contactPhone.trim().slice(0, FIELD_LIMITS.PHONE_MAX),
        email: contactEmail.trim().slice(0, FIELD_LIMITS.EMAIL_MAX),
        status: currentOrg?.status || 'pending',
        createdAt: currentOrg?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        if (currentOrg) {
          await updateDoc(doc(db, 'organizations', orgId), {
            name: orgPayload.name,
            type: orgPayload.type,
            kabupaten: orgPayload.kabupaten,
            kecamatan: orgPayload.kecamatan,
            ketuaName: orgPayload.ketuaName,
            sekretarisName: orgPayload.sekretarisName,
            phone: orgPayload.phone,
            email: orgPayload.email,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'organizations', orgId), orgPayload);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `organizations/${orgId}`);
      }

      if (mode === 'pac_registration') {
        const regId = currentReg?.id || createSafeId('reg');
        const regPayload = {
          id: regId,
          ownerUid: currentReg?.ownerUid || profile.uid,
          organizationId: orgId,
          organizationName: orgPayload.name,
          kabupaten: orgPayload.kabupaten,
          ketuaPac: orgPayload.ketuaName,
          sekretarisPac: orgPayload.sekretarisName,
          contactPhone: orgPayload.phone,
          contactEmail: orgPayload.email,
          delegateCount: delegates.length,
          mandatDocUrl: mandatUrl.trim().slice(0, FIELD_LIMITS.URL_MAX),
          mandatFileName: mandatFileName.trim().slice(0, 200),
          rekomendasiDocUrl: rekomUrl.trim().slice(0, FIELD_LIMITS.URL_MAX),
          rekomendasiFileName: rekomFileName.trim().slice(0, 200),
          otherDocUrl: '',
          otherFileName: '',
          status: 'pending' as const,
          createdAt: currentReg?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        try {
          if (currentReg) {
            await updateDoc(doc(db, 'registrations', regId), {
              organizationName: regPayload.organizationName,
              kabupaten: regPayload.kabupaten,
              ketuaPac: regPayload.ketuaPac,
              sekretarisPac: regPayload.sekretarisPac,
              contactPhone: regPayload.contactPhone,
              contactEmail: regPayload.contactEmail,
              delegateCount: regPayload.delegateCount,
              mandatDocUrl: regPayload.mandatDocUrl,
              mandatFileName: regPayload.mandatFileName,
              rekomendasiDocUrl: regPayload.rekomendasiDocUrl,
              rekomendasiFileName: regPayload.rekomendasiFileName,
              otherDocUrl: '',
              otherFileName: '',
              status: 'pending',
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, 'registrations', regId), regPayload);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `registrations/${regId}`);
        }
      }

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: mode === 'pac_registration' ? 'AJUKAN_BERKAS_PENDAFTARAN' : 'PERBARUI_PROFIL_ORGANISASI',
        targetCollection: mode === 'pac_registration' ? 'registrations' : 'organizations',
        targetId: orgId,
        details: `Menyimpan data organisasi ${orgPayload.name}.`,
      });

      showToast('Data organisasi dan berkas pendaftaran berhasil disimpan.', 'success');
      await onReload();
    } finally {
      setSavingOrg(false);
    }
  };

  const openNewDelegate = () => {
    if (!isStaff && delegates.length >= MAX_DELEGATES_PER_ORG) {
      showToast(
        `Kuota maksimal ${MAX_DELEGATES_PER_ORG} delegasi Peserta Penuh per organisasi telah terpenuhi.`,
        'error'
      );
      return;
    }
    setEditingDelegate(null);
    setFullName('');
    setNik('');
    setBirthPlace('Majalengka');
    setBirthDate('');
    setGender('L');
    setAddress('');
    setWhatsapp('');
    setDelEmail('');
    setJabatan('Pengurus PAC');
    setAsalPac(orgName || profile?.organizationName || KECAMATAN_MAJALENGKA[0]);
    setPhotoUrl('');
    setShowDelegateForm(true);
  };

  const openEditDelegate = (d: Delegate) => {
    setEditingDelegate(d);
    setFullName(d.fullName);
    setNik(d.nik || '');
    setBirthPlace(d.birthPlace);
    setBirthDate(d.birthDate);
    setGender(d.gender);
    setAddress(d.address);
    setWhatsapp(d.whatsapp);
    setDelEmail(d.email);
    setJabatan(d.jabatan);
    setAsalPac(d.asalPac);
    setPhotoUrl(d.photoUrl || '');
    setShowDelegateForm(true);
  };

  const handleSaveDelegate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    if (!editingDelegate && !isStaff && delegates.length >= MAX_DELEGATES_PER_ORG) {
      showToast(
        `Maksimal ${MAX_DELEGATES_PER_ORG} delegasi Peserta Penuh per organisasi telah tercapai.`,
        'error'
      );
      return;
    }

    if (
      fullName.trim().length < 2 ||
      birthPlace.trim().length < 2 ||
      !birthDate.trim() ||
      address.trim().length < 4 ||
      whatsapp.trim().length < 6 ||
      !delEmail.includes('@') ||
      jabatan.trim().length < 2
    ) {
      showToast('Harap lengkapi seluruh biodata wajib delegasi dengan format yang benar.', 'error');
      return;
    }

    setSavingDelegate(true);
    try {
      const delId = editingDelegate?.id || createSafeId('del');
      const orgId = currentOrg?.id || profile.organizationId || createSafeId('org');

      if (editingDelegate) {
        await updateDoc(doc(db, 'delegates', delId), {
          organizationId: orgId,
          organizationName: asalPac.trim().slice(0, FIELD_LIMITS.ORG_NAME_MAX),
          fullName: fullName.trim().slice(0, FIELD_LIMITS.FULL_NAME_MAX),
          nik: nik.trim().slice(0, 24),
          birthPlace: birthPlace.trim().slice(0, 100),
          birthDate: birthDate.trim().slice(0, 20),
          gender,
          address: address.trim().slice(0, FIELD_LIMITS.ADDRESS_MAX),
          whatsapp: whatsapp.trim().slice(0, FIELD_LIMITS.PHONE_MAX),
          email: delEmail.trim().slice(0, FIELD_LIMITS.EMAIL_MAX),
          jabatan: jabatan.trim().slice(0, 120),
          asalPac: asalPac.trim().slice(0, FIELD_LIMITS.ORG_NAME_MAX),
          delegateStatus,
          photoUrl: photoUrl.trim().slice(0, FIELD_LIMITS.URL_MAX),
          verificationStatus: 'submitted',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'delegates', delId), {
          id: delId,
          ownerUid: profile.uid,
          organizationId: orgId,
          organizationName: asalPac.trim().slice(0, FIELD_LIMITS.ORG_NAME_MAX),
          registrationId: currentReg?.id || '',
          fullName: fullName.trim().slice(0, FIELD_LIMITS.FULL_NAME_MAX),
          nik: nik.trim().slice(0, 24),
          birthPlace: birthPlace.trim().slice(0, 100),
          birthDate: birthDate.trim().slice(0, 20),
          gender,
          address: address.trim().slice(0, FIELD_LIMITS.ADDRESS_MAX),
          whatsapp: whatsapp.trim().slice(0, FIELD_LIMITS.PHONE_MAX),
          email: delEmail.trim().slice(0, FIELD_LIMITS.EMAIL_MAX),
          jabatan: jabatan.trim().slice(0, 120),
          asalPac: asalPac.trim().slice(0, FIELD_LIMITS.ORG_NAME_MAX),
          delegateStatus,
          photoUrl: photoUrl.trim().slice(0, FIELD_LIMITS.URL_MAX),
          verificationStatus: 'submitted',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: editingDelegate ? 'UBAH_DATA_DELEGASI' : 'TAMBAH_DELEGASI',
        targetCollection: 'delegates',
        targetId: delId,
        details: `${editingDelegate ? 'Memperbarui' : 'Mendaftarkan'} delegasi ${fullName.trim()} (${asalPac}).`,
      });

      showToast(
        editingDelegate ? 'Data delegasi berhasil diperbarui.' : 'Delegasi baru berhasil didaftarkan.',
        'success'
      );
      setShowDelegateForm(false);
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'delegates');
    } finally {
      setSavingDelegate(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !profile) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'delegates', deleteTarget.id));
      await writeAuditLog({
        actorUid: profile.uid,
        actorEmail: profile.email,
        actorName: profile.displayName,
        actorRole: profile.role,
        action: 'HAPUS_DELEGASI',
        targetCollection: 'delegates',
        targetId: deleteTarget.id,
        details: `Menghapus data delegasi ${deleteTarget.fullName}.`,
      });
      showToast(`Data delegasi ${deleteTarget.fullName} berhasil dihapus.`, 'success');
      setDeleteTarget(null);
      await onReload();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `delegates/${deleteTarget.id}`);
    } finally {
      setDeleting(false);
    }
  };

  // --- VIEW: MY DIGITAL CARDS ---
  if (mode === 'my_card') {
    const verifiedList = delegates.filter((d) => d.verificationStatus === 'verified');
    const selected = previewCardDelegate || verifiedList[0] || delegates[0];
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl border border-[#087443]/12 p-6">
          <h2 className="font-display font-bold text-lg text-[#17251F]">
            Kartu Peserta Digital & QR Code Resmi
          </h2>
          <p className="text-sm text-[#17251F]/70 mt-1">
            Pilih delegasi untuk menampilkan atau mencetak kartu peserta digital Konfercab XII IPNU
            Kabupaten Majalengka.
          </p>
          {delegates.length > 1 && (
            <div className="flex flex-wrap gap-2 mt-4">
              {delegates.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setPreviewCardDelegate(d)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    selected?.id === d.id
                      ? 'bg-[#087443] text-white border-[#087443]'
                      : 'bg-[#F5F8F6] text-[#17251F] border-[#087443]/15 hover:border-[#087443]/40'
                  }`}
                >
                  {d.fullName}
                </button>
              ))}
            </div>
          )}
        </div>

        {selected ? (
          <DigitalIdCard delegate={selected} />
        ) : (
          <div className="bg-white rounded-2xl border border-[#087443]/12 p-12 text-center">
            <IdCard className="w-10 h-10 text-[#087443]/50 mx-auto mb-3" />
            <p className="font-display font-bold text-base text-[#17251F]">
              Belum Ada Data Delegasi
            </p>
            <p className="text-sm text-[#17251F]/65 mt-1">
              Daftarkan delegasi terlebih dahulu melalui menu Data Delegasi untuk memperoleh kartu
              peserta digital.
            </p>
          </div>
        )}
      </div>
    );
  }

  // --- VIEW: ORGANIZATION PROFILE / REGISTRATION DOCUMENTS ---
  if (mode === 'pac_profile' || mode === 'pac_registration') {
    return (
      <div className="space-y-6">
        {mode === 'pac_registration' && (
          <div className="bg-white rounded-2xl border border-[#087443]/12 p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#17251F]">
                  Indikator Kelengkapan Berkas Organisasi
                </h2>
                <p className="text-sm text-[#17251F]/65 mt-0.5">
                  Lengkapi Surat Mandat Resmi, SP / Surat Pengesahan, serta minimal 1 delegasi
                  Peserta Penuh (maksimal {MAX_DELEGATES_PER_ORG} delegasi).
                </p>
              </div>
              <div className="font-mono text-sm font-bold text-[#087443] tabular-nums">
                {docProgressCount} / 3 Lengkap
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
              {[
                { label: 'Surat Mandat Resmi', ok: Boolean(mandatUrl.trim()) },
                { label: 'SP / Surat Pengesahan', ok: Boolean(rekomUrl.trim()) },
                {
                  label: `Delegasi (${delegates.length}/${MAX_DELEGATES_PER_ORG} Peserta Penuh)`,
                  ok: delegates.length > 0,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border text-xs font-semibold ${
                    item.ok
                      ? 'bg-[#087443]/8 border-[#087443]/25 text-[#064E35]'
                      : 'bg-[#F5F8F6] border-[#17251F]/10 text-[#17251F]/60'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${item.ok ? 'text-[#087443]' : 'text-[#17251F]/30'}`}
                  />
                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <form
          onSubmit={handleSaveOrganizationAndRegistration}
          className="bg-white rounded-2xl border border-[#087443]/12 p-6 sm:p-8 space-y-6"
        >
          <div>
            <h3 className="font-display font-bold text-lg text-[#064E35]">
              Identitas Organisasi (PAC / PK / PR)
            </h3>
            <p className="text-xs text-[#17251F]/65 mt-1">
              Sesuaikan data pimpinan pengirim utusan Konferensi Cabang XII IPNU Majalengka.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Nama PAC / PK / PR *
              </label>
              <input
                list="org-pac-options"
                required
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
              <datalist id="org-pac-options">
                {KECAMATAN_MAJALENGKA.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Tingkat Organisasi *
              </label>
              <select
                value={orgType}
                onChange={(e) => setOrgType(e.target.value as Organization['type'])}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              >
                <option value="PAC">PAC (Pimpinan Anak Cabang)</option>
                <option value="PK">PK (Pimpinan Komisariat)</option>
                <option value="PR">PR (Pimpinan Ranting)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Kabupaten / Kota *
              </label>
              <input
                required
                value={kabupaten}
                onChange={(e) => setKabupaten(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Nama Ketua PAC/PK/PR *
              </label>
              <input
                required
                value={ketuaName}
                onChange={(e) => setKetuaName(e.target.value)}
                placeholder="Nama lengkap ketua"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Nama Sekretaris PAC/PK/PR *
              </label>
              <input
                required
                value={sekretarisName}
                onChange={(e) => setSekretarisName(e.target.value)}
                placeholder="Nama lengkap sekretaris"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Nomor Kontak (WhatsApp) *
              </label>
              <input
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="08xxxxxxxxxx"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#17251F]/80 mb-1.5">
                Email Resmi Organisasi *
              </label>
              <input
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
              />
            </div>
          </div>

          {mode === 'pac_registration' && (
            <div className="pt-6 border-t border-[#087443]/10 space-y-5">
              <div>
                <h3 className="font-display font-bold text-lg text-[#064E35]">
                  Dokumen Persyaratan Pendaftaran
                </h3>
                <p className="text-xs text-[#17251F]/65 mt-1">
                  Persyaratan organisasi terdiri atas <strong>Surat Mandat Resmi</strong> dan{' '}
                  <strong>SP / Surat Pengesahan</strong>. Unggah berkas PDF/gambar langsung dan
                  semua file akan otomatis terkumpul di Drive Pusat Panitia.
                </p>
              </div>

              <div className="rounded-xl bg-[#EAF3EE] border border-[#087443]/20 p-4 flex items-start gap-3">
                <HardDrive className="w-5 h-5 text-[#087443] shrink-0 mt-0.5" />
                <div className="text-xs">
                  <p className="font-semibold text-[#064E35]">
                    Penyimpanan Otomatis ke Drive Pusat Panitia
                  </p>
                  <p className="text-[#17251F]/70 mt-0.5 leading-relaxed">
                    Anda tidak perlu menghubungkan Google Drive pribadi. Klik tombol unggah pada
                    masing-masing dokumen di bawah dan berkas otomatis terkumpul di Drive Pusat
                    Panitia Konfercab XII.
                  </p>
                </div>
              </div>

              {[
                {
                  label: 'Surat Mandat Resmi *',
                  url: mandatUrl,
                  setUrl: setMandatUrl,
                  fileName: mandatFileName,
                  setFileName: setMandatFileName,
                  category: 'surat_mandat' as CentralFileCategory,
                },
                {
                  label: 'SP / Surat Pengesahan *',
                  url: rekomUrl,
                  setUrl: setRekomUrl,
                  fileName: rekomFileName,
                  setFileName: setRekomFileName,
                  category: 'surat_pengesahan' as CentralFileCategory,
                },
              ].map((docField) => (
                <div
                  key={docField.category}
                  className="rounded-xl bg-[#F5F8F6] border border-[#087443]/12 p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#17251F]">{docField.label}</label>
                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] transition-colors cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingField === docField.category
                        ? 'Mengunggah ke Drive Pusat...'
                        : 'Unggah Dokumen (PDF / Foto)'}
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp"
                        disabled={uploadingField !== null}
                        className="hidden"
                        onChange={(e) => {
                          const selectedFile = e.target.files?.[0];
                          e.target.value = '';
                          void handleFileUpload(selectedFile, docField.category, (u, n) => {
                            docField.setUrl(u);
                            docField.setFileName(n);
                          });
                        }}
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={docField.url}
                      onChange={(e) => docField.setUrl(e.target.value)}
                      placeholder="Tautan Drive Pusat terisi otomatis setelah unggah, atau tempel tautan..."
                      className="flex-1 px-3.5 py-2 rounded-lg border border-[#17251F]/15 bg-white text-xs text-[#17251F] focus:outline-none focus:border-[#087443]"
                    />
                    {docField.url.trim() && (
                      <a
                        href={docField.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#087443]/20 bg-white text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Lihat
                      </a>
                    )}
                  </div>
                  {docField.fileName && (
                    <p className="text-[11px] text-[#087443] font-medium flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5" />
                      Berkas tersimpan di Drive Pusat: {docField.fileName}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={savingOrg}
              className="px-6 py-3 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer disabled:opacity-50"
            >
              {savingOrg
                ? 'Menyimpan...'
                : mode === 'pac_registration'
                  ? 'Simpan & Ajukan Verifikasi Panitia'
                  : 'Simpan Profil Organisasi'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // --- VIEW: DELEGATES MANAGEMENT ---
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white rounded-2xl border border-[#087443]/12 p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-display font-bold text-lg text-[#17251F]">
              {isStaff ? 'Daftar Delegasi Masuk' : 'Data Delegasi Organisasi'}
            </h2>
            {!isStaff && (
              <span
                className={`px-2.5 py-0.5 rounded-lg border font-mono text-xs font-bold tabular-nums ${
                  reachedMaxDelegates
                    ? 'bg-[#D9A928]/15 border-[#D9A928]/35 text-[#6B4F08]'
                    : 'bg-[#087443]/8 border-[#087443]/20 text-[#064E35]'
                }`}
              >
                {delegates.length} / {MAX_DELEGATES_PER_ORG} Peserta Penuh
              </span>
            )}
          </div>
          <p className="text-sm text-[#17251F]/65 mt-0.5">
            Setiap organisasi PAC, PK, atau PR maksimal mendaftarkan {MAX_DELEGATES_PER_ORG} delegasi
            dan seluruhnya berstatus <strong>Peserta Penuh</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewDelegate}
          disabled={reachedMaxDelegates}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {reachedMaxDelegates ? <Lock className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {reachedMaxDelegates
            ? `Kuota Penuh (${MAX_DELEGATES_PER_ORG}/${MAX_DELEGATES_PER_ORG})`
            : 'Tambah Delegasi'}
        </button>
      </div>

      {isStaff && delegates.length > 0 && (
        <div className="bg-white rounded-2xl border border-[#087443]/15 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-sm text-[#064E35]">
              Unduh Massal ID Card Peserta (5,4 × 8,5 cm)
            </h3>
            <p className="text-xs text-[#17251F]/65 mt-0.5">
              {bulkProgress ||
                'Unduh seluruh kartu peserta siap cetak dalam format gambar PNG atau JPG (dikemas ZIP).'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={bulkScope}
              onChange={(e) => setBulkScope(e.target.value as 'verified' | 'all')}
              disabled={bulkProgress !== null}
              className="px-3 py-2 rounded-xl border border-[#087443]/20 bg-[#F5F8F6] text-xs font-semibold text-[#064E35] cursor-pointer"
            >
              <option value="verified">
                Terverifikasi ({delegates.filter((d) => d.verificationStatus === 'verified').length})
              </option>
              <option value="all">Semua Peserta ({delegates.length})</option>
            </select>
            <button
              type="button"
              disabled={bulkProgress !== null}
              onClick={() => void handleBulkCardDownload('png')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Massal PNG (.zip)
            </button>
            <button
              type="button"
              disabled={bulkProgress !== null}
              onClick={() => void handleBulkCardDownload('jpg')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#087443]/25 bg-white text-[#064E35] text-xs font-semibold hover:bg-[#EAF3EE] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh Massal JPG (.zip)
            </button>
          </div>
        </div>
      )}

      {/* Delegate Table */}
      <div className="bg-white rounded-2xl border border-[#087443]/12 overflow-hidden">
        {delegates.length === 0 ? (
          <div className="p-12 text-center">
            <UserPlus className="w-10 h-10 text-[#087443]/50 mx-auto mb-3" />
            <h3 className="font-display font-bold text-base text-[#17251F]">
              Belum Ada Delegasi Terdaftar
            </h3>
            <p className="text-sm text-[#17251F]/65 mt-1 max-w-md mx-auto">
              Klik tombol &ldquo;Tambah Delegasi&rdquo; untuk mendaftarkan peserta utusan dari PAC,
              Komisariat, atau Ranting Anda.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#F5F8F6] border-b border-[#087443]/10 text-xs font-semibold text-[#17251F]/70">
                  <th className="py-3.5 px-4">No. Reg</th>
                  <th className="py-3.5 px-4">Nama Lengkap</th>
                  <th className="py-3.5 px-4">Asal PAC / Organisasi</th>
                  <th className="py-3.5 px-4">Status Utusan</th>
                  <th className="py-3.5 px-4">Verifikasi</th>
                  <th className="py-3.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#087443]/10">
                {delegates.map((d) => {
                  const statusInfo = VERIFICATION_LABEL[d.verificationStatus];
                  const canEdit = isStaff || d.verificationStatus !== 'verified';
                  const canDelete =
                    isStaff || d.verificationStatus === 'draft' || d.verificationStatus === 'rejected';
                  return (
                    <tr key={d.id} className="hover:bg-[#F5F8F6]/60 transition-colors">
                      <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#064E35] tabular-nums whitespace-nowrap">
                        {d.registrationNumber || 'Menunggu'}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#17251F]">{d.fullName}</p>
                        <p className="text-xs text-[#17251F]/60">
                          {d.jabatan} · {d.whatsapp}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#17251F]/80">
                        {d.asalPac || d.organizationName}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-medium text-[#17251F]">
                        {d.delegateStatus}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap ${statusInfo.style}`}
                        >
                          {statusInfo.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewCardDelegate(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#087443]/20 text-xs font-semibold text-[#064E35] hover:bg-[#087443] hover:text-white transition-colors cursor-pointer"
                          title="Lihat Kartu Digital"
                        >
                          <IdCard className="w-3.5 h-3.5" />
                          Kartu
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditDelegate(d)}
                            className="inline-flex items-center p-1.5 rounded-lg border border-[#17251F]/15 text-[#17251F]/70 hover:text-[#087443] cursor-pointer"
                            title="Ubah Data"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(d)}
                            className="inline-flex items-center p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                            title="Hapus Data"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Delegate Add/Edit Modal */}
      {showDelegateForm && (
        <div
          className="fixed inset-0 z-50 bg-[#17251F]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-[#087443]/15 max-w-2xl w-full p-6 sm:p-8 shadow-xl my-8 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#087443]/10">
              <h3 className="font-display font-bold text-xl text-[#064E35]">
                {editingDelegate ? 'Ubah Data Delegasi' : 'Formulir Identitas Delegasi'}
              </h3>
              <button
                type="button"
                onClick={() => setShowDelegateForm(false)}
                className="p-2 rounded-lg text-[#17251F]/50 hover:text-[#17251F] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDelegate} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Nama Lengkap *
                  </label>
                  <input
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Sesuai KTP / KTA IPNU"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    NIK (Opsional)
                  </label>
                  <input
                    value={nik}
                    onChange={(e) => setNik(e.target.value)}
                    placeholder="16 digit NIK"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm font-mono focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Jenis Kelamin *
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'L' | 'P')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Tempat Lahir *
                  </label>
                  <input
                    required
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Tanggal Lahir *
                  </label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Nomor WhatsApp *
                  </label>
                  <input
                    required
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Email Peserta *
                  </label>
                  <input
                    type="email"
                    required
                    value={delEmail}
                    onChange={(e) => setDelEmail(e.target.value)}
                    placeholder="email@peserta.id"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Jabatan Organisasi *
                  </label>
                  <input
                    required
                    value={jabatan}
                    onChange={(e) => setJabatan(e.target.value)}
                    placeholder="Ketua / Sekretaris / Delegasi"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Asal PAC / PK / PR *
                  </label>
                  <input
                    list="del-pac-list"
                    required
                    value={asalPac}
                    onChange={(e) => setAsalPac(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                  <datalist id="del-pac-list">
                    {KECAMATAN_MAJALENGKA.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Status Utusan *
                  </label>
                  <div className="w-full px-3.5 py-2.5 rounded-xl border border-[#087443]/25 bg-[#087443]/6 text-sm font-semibold text-[#064E35] flex items-center justify-between">
                    <span>Peserta Penuh</span>
                    <Lock className="w-3.5 h-3.5 text-[#087443]" />
                  </div>
                  <p className="text-[11px] text-[#17251F]/60 mt-1">
                    Seluruh utusan ditetapkan sebagai Peserta Penuh (maks. {MAX_DELEGATES_PER_ORG}{' '}
                    delegasi per organisasi).
                  </p>
                </div>

                <div className="sm:col-span-2 rounded-xl bg-[#F5F8F6] border border-[#087443]/15 p-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#17251F]">
                      Foto Peserta (Tersimpan Otomatis ke Drive Pusat)
                    </label>
                    <p className="text-[11px] text-[#17251F]/65 mt-0.5">
                      Unggah pas foto peserta (JPG/PNG/WEBP). Foto otomatis tersimpan ke Drive Pusat
                      Panitia dan langsung tampil di Kartu Peserta Digital.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="w-16 h-20 rounded-xl bg-white border border-[#087443]/20 flex items-center justify-center overflow-hidden shrink-0">
                      {photoUrl.trim() ? (
                        <img
                          src={photoUrl}
                          alt="Preview Foto Peserta"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-5 h-5 text-[#17251F]/30" />
                      )}
                    </div>
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap gap-2">
                        <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] transition-colors cursor-pointer shrink-0">
                          <Upload className="w-3.5 h-3.5" />
                          {uploadingField === 'foto_peserta'
                            ? 'Mengunggah ke Drive Pusat...'
                            : 'Unggah Foto Peserta'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={uploadingField !== null}
                            className="hidden"
                            onChange={(e) => {
                              const selectedPhoto = e.target.files?.[0];
                              e.target.value = '';
                              void handleFileUpload(selectedPhoto, 'foto_peserta', (u) =>
                                setPhotoUrl(u)
                              );
                            }}
                          />
                        </label>
                        {photoUrl.trim() && (
                          <button
                            type="button"
                            onClick={() => setPhotoUrl('')}
                            className="px-3 py-2 rounded-xl border border-red-200 bg-white text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            Hapus Foto
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={photoUrl}
                        onChange={(e) => setPhotoUrl(e.target.value)}
                        placeholder="Tautan foto terisi otomatis setelah unggah, atau tempel URL foto..."
                        className="w-full px-3 py-2 rounded-xl border border-[#17251F]/15 bg-white text-xs focus:outline-none focus:border-[#087443]"
                      />
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#17251F]/80 mb-1">
                    Alamat Domisili Lengkap *
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#17251F]/15 text-sm focus:outline-none focus:border-[#087443]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-3 border-t border-[#087443]/10">
                <button
                  type="button"
                  onClick={() => setShowDelegateForm(false)}
                  className="px-4 py-2.5 rounded-xl border border-[#17251F]/15 text-sm font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingDelegate}
                  className="px-6 py-2.5 rounded-xl bg-[#087443] text-white text-sm font-semibold hover:bg-[#064E35] cursor-pointer disabled:opacity-50"
                >
                  {savingDelegate ? 'Menyimpan...' : 'Simpan Data Delegasi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Digital Card Modal */}
      {previewCardDelegate && (
        <div
          className="fixed inset-0 z-50 bg-[#17251F]/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-w-2xl w-full relative my-8">
            <button
              type="button"
              onClick={() => setPreviewCardDelegate(null)}
              className="mb-3 ml-auto flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-xs font-semibold text-[#17251F] shadow-sm cursor-pointer"
            >
              <X className="w-4 h-4" />
              Tutup Kartu
            </button>
            <DigitalIdCard delegate={previewCardDelegate} />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Data Delegasi?"
        description={`Apakah Anda yakin ingin menghapus data delegasi "${deleteTarget?.fullName}"? Tindakan ini tidak dapat dibatalkan.`}
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
};

