import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, writeAuditLog } from './firebase';
import { UserProfile } from '../types';

export async function seedDemoConferenceData(actor: UserProfile): Promise<void> {
  const batch = writeBatch(db);

  // 1. System Settings
  batch.set(doc(db, 'system_settings', 'konfercab_config'), {
    registrationStatus: 'open',
    registrationDeadline: '15 Desember 2026',
    eventDateLabel: '19–20 Desember 2026',
    eventLocation: 'Gedung Islamic Centre Kabupaten Majalengka',
    themeTitle: 'Rekonstruksi Kaderisasi Pelajar NU Majalengka yang Adaptif, Berdaya Saing, dan Berakhlak Mulia',
    contactWhatsapp: '0812-0000-1212 (Panitia SC/OC)',
    contactEmail: 'konfercab.ipnumjl@gmail.com',
    updatedByUid: actor.uid,
    updatedAt: serverTimestamp(),
  });

  // 2. Agendas (4 sample schedules)
  const demoAgendas = [
    {
      id: 'demo_ag_1',
      title: '[DEMO] Registrasi Ulang & Pembukaan Konfercab XII',
      description: 'Pemindaian QR Code peserta, pembukaan resmi oleh PCNU Kabupaten Majalengka, dan sambutan Ketua PC IPNU.',
      dateLabel: 'Sabtu, 19 Desember 2026',
      startTime: '08:00',
      endTime: '11:30',
      location: 'Aula Utama Islamic Centre Majalengka',
      speakerOrLead: 'Panitia OC & PCNU Kab. Majalengka',
      category: 'Pembukaan',
      order: 1,
    },
    {
      id: 'demo_ag_2',
      title: '[DEMO] Sidang Pleno I: Pengesahan Tata Tertib & Jadwal',
      description: 'Pembahasan dan penetapan tata tertib persidangan Konfercab XII serta pengesahan kuorum delegasi.',
      dateLabel: 'Sabtu, 19 Desember 2026',
      startTime: '13:00',
      endTime: '15:00',
      location: 'Aula Utama Islamic Centre Majalengka',
      speakerOrLead: 'Presidium Sidang Sementara',
      category: 'Sidang Pleno',
      order: 2,
    },
    {
      id: 'demo_ag_3',
      title: '[DEMO] Sidang Komisi A, B, dan C (Organisasi, Program, Rekomendasi)',
      description: 'Pembahasan draf materi komisi organisasi, garis besar program kerja, dan rekomendasi strategis daerah.',
      dateLabel: 'Sabtu, 19 Desember 2026',
      startTime: '19:30',
      endTime: '22:00',
      location: 'Ruang Komisi 1, 2, dan 3',
      speakerOrLead: 'Pimpinan Sidang Komisi',
      category: 'Sidang Komisi',
      order: 3,
    },
    {
      id: 'demo_ag_4',
      title: '[DEMO] Sidang Pleno Pemilihan Ketua PC IPNU & Formatur',
      description: 'Penyampaian visi-misi bakal calon, pemungutan suara delegasi terverifikasi, dan penetapan Ketua Terpilih.',
      dateLabel: 'Minggu, 20 Desember 2026',
      startTime: '09:00',
      endTime: '12:00',
      location: 'Aula Utama Islamic Centre Majalengka',
      speakerOrLead: 'PW IPNU Jawa Barat',
      category: 'Pemilihan',
      order: 4,
    },
  ];

  demoAgendas.forEach((ag) => {
    batch.set(doc(db, 'agendas', ag.id), {
      ...ag,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // 3. Announcements (4 categories)
  const demoAnnouncements = [
    {
      id: 'demo_ann_1',
      title: '[DEMO] Pembukaan Pendaftaran Delegasi PAC, PK, dan PR Se-Majalengka',
      summary: 'Seluruh Pimpinan Anak Cabang, Komisariat, dan Ranting dimohon segera melengkapi berkas surat mandat melalui SIK.',
      content: 'Pendaftaran delegasi Konferensi Cabang XII PC IPNU Kabupaten Majalengka dibuka secara daring melalui sistem ini. Pastikan seluruh dokumen bertanda tangan dan berstempel resmi telah diunggah sebelum batas akhir.',
      category: 'Pengumuman Resmi',
      authorName: 'Panitia Pengarah (SC)',
      isPinned: true,
    },
    {
      id: 'demo_ann_2',
      title: '[DEMO] Ketentuan Tata Tertib Peserta & Hak Suara Konfercab XII',
      summary: 'Ringkasan aturan ketertiban persidangan, pemakaian jas almamater resmi IPNU, dan keabsahan kartu peserta QR.',
      content: 'Setiap peserta wajib mengenakan seragam resmi/almamater IPNU, melakukan absensi QR Code sebelum memasuki ruang sidang pleno maupun komisi, serta menjaga ketertiban forum.',
      category: 'Tata Tertib',
      authorName: 'Sterring Committee',
      isPinned: false,
    },
    {
      id: 'demo_ann_3',
      title: '[DEMO] Persyaratan Administrasi Delegasi PAC/PK/PR',
      summary: 'Daftar dokumen wajib: Surat Mandat Resmi, SP / Surat Pengesahan, dan pas foto peserta (maks. 3 delegasi Peserta Penuh).',
      content: 'Setiap PAC, PK, atau PR maksimal mendaftarkan 3 delegasi Peserta Penuh dengan melampirkan Surat Mandat Resmi, SP / Surat Pengesahan, serta pas foto peserta yang dapat langsung diunggah ke Google Drive melalui SIK.',
      category: 'Persyaratan',
      authorName: 'Tim Verifikasi Administrasi',
      isPinned: false,
    },
  ];

  demoAnnouncements.forEach((ann) => {
    batch.set(doc(db, 'announcements', ann.id), {
      ...ann,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // 4. Public Conference Documents (2 sample docs)
  const demoDocs = [
    {
      id: 'demo_doc_1',
      title: '[DEMO] Panduan Teknis Pendaftaran Delegasi SIK Konfercab XII',
      description: 'Petunjuk langkah demi langkah pendaftaran akun PAC dan pengisian biodata utusan.',
      category: 'Panduan',
      fileUrl: 'https://ipnu.or.id',
      fileSizeLabel: 'PDF · 1,2 MB',
      accessLevel: 'public',
      uploadedByUid: actor.uid,
    },
    {
      id: 'demo_doc_2',
      title: '[DEMO] Draf Rancangan Tata Tertib Konferensi Cabang XII',
      description: 'Bahan bacaan awal sebelum pembahasan pada Sidang Pleno I.',
      category: 'Tata Tertib',
      fileUrl: 'https://ipnu.or.id',
      fileSizeLabel: 'PDF · 840 KB',
      accessLevel: 'public',
      uploadedByUid: actor.uid,
    },
  ];

  demoDocs.forEach((d) => {
    batch.set(doc(db, 'documents', d.id), {
      ...d,
      isDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  // 5. Sample Organizations & Delegates (clearly labeled [DEMO])
  const demoOrgs = [
    {
      id: 'demo_org_majalengka',
      ownerUid: actor.uid,
      name: '[DEMO] PAC IPNU Kec. Majalengka',
      type: 'PAC',
      kabupaten: 'Kabupaten Majalengka',
      kecamatan: 'Majalengka',
      ketuaName: 'Ahmad Fauzi [DEMO]',
      sekretarisName: 'Rizky Pratama [DEMO]',
      phone: '081234567801',
      email: 'pac.majalengka.demo@ipnu.local',
      status: 'verified',
      isDemo: true,
    },
    {
      id: 'demo_org_kadipaten',
      ownerUid: actor.uid,
      name: '[DEMO] PAC IPNU Kec. Kadipaten',
      type: 'PAC',
      kabupaten: 'Kabupaten Majalengka',
      kecamatan: 'Kadipaten',
      ketuaName: 'M. Ilham Maulana [DEMO]',
      sekretarisName: 'Dede Kurniawan [DEMO]',
      phone: '081234567802',
      email: 'pac.kadipaten.demo@ipnu.local',
      status: 'pending',
      isDemo: true,
    },
  ];

  demoOrgs.forEach((o) => {
    batch.set(doc(db, 'organizations', o.id), {
      ...o,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const demoDelegates = [
    {
      id: 'demo_del_001',
      ownerUid: actor.uid,
      organizationId: 'demo_org_majalengka',
      organizationName: '[DEMO] PAC IPNU Kec. Majalengka',
      fullName: 'Ahmad Fauzi [DEMO]',
      nik: '3210010101020001',
      birthPlace: 'Majalengka',
      birthDate: '2002-05-14',
      gender: 'L',
      address: 'Jl. KH. Abdul Halim No. 12, Majalengka',
      whatsapp: '081234567801',
      email: 'ahmad.demo@ipnu.local',
      jabatan: 'Ketua PAC',
      asalPac: 'PAC IPNU Kec. Majalengka',
      delegateStatus: 'Peserta Penuh',
      registrationNumber: 'KFC12-DEMO-001',
      qrToken: 'SIK-KFC12-DEMO-001',
      verificationStatus: 'verified',
      verificationNote: 'Berkas mandat dan identitas lengkap (Data Demo).',
      isDemo: true,
    },
    {
      id: 'demo_del_002',
      ownerUid: actor.uid,
      organizationId: 'demo_org_kadipaten',
      organizationName: '[DEMO] PAC IPNU Kec. Kadipaten',
      fullName: 'M. Ilham Maulana [DEMO]',
      nik: '3210020304030002',
      birthPlace: 'Majalengka',
      birthDate: '2003-08-21',
      gender: 'L',
      address: 'Desa Heuleut, Kec. Kadipaten, Majalengka',
      whatsapp: '081234567802',
      email: 'ilham.demo@ipnu.local',
      jabatan: 'Ketua PAC',
      asalPac: 'PAC IPNU Kec. Kadipaten',
      delegateStatus: 'Peserta Penuh',
      registrationNumber: 'KFC12-DEMO-002',
      qrToken: 'SIK-KFC12-DEMO-002',
      verificationStatus: 'submitted',
      verificationNote: 'Menunggu pemeriksaan panitia verifikasi.',
      isDemo: true,
    },
  ];

  demoDelegates.forEach((del) => {
    batch.set(doc(db, 'delegates', del.id), {
      ...del,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  await batch.commit();

  await writeAuditLog({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.displayName,
    actorRole: actor.role,
    action: 'MUAT_DATA_DEMO',
    targetCollection: 'system_settings',
    targetId: 'konfercab_config',
    details: 'Memuat data contoh berlabel [DEMO] untuk Konfercab XII IPNU Majalengka.',
  });
}
