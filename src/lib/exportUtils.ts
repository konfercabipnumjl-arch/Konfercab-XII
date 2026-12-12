import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { AttendanceRecord, Delegate } from '../types';

const STATUS_ID_LABEL: Record<string, string> = {
  draft: 'Draf',
  submitted: 'Menunggu Verifikasi',
  in_review: 'Dalam Pemeriksaan',
  verified: 'Terverifikasi',
  rejected: 'Perlu Perbaikan',
};

export function exportDelegatesToExcel(delegates: Delegate[], filenamePrefix = 'Rekap_Delegasi_Konfercab_XII'): void {
  const rows = delegates.map((d, index) => ({
    No: index + 1,
    'No. Registrasi': d.registrationNumber || '-',
    'Nama Lengkap': d.fullName,
    'Asal PAC / Organisasi': d.asalPac || d.organizationName,
    Jabatan: d.jabatan,
    'Status Utusan': d.delegateStatus,
    'Jenis Kelamin': d.gender === 'L' ? 'Laki-laki' : 'Perempuan',
    'Tempat, Tanggal Lahir': `${d.birthPlace}, ${d.birthDate}`,
    'No. WhatsApp': d.whatsapp,
    Email: d.email,
    'Status Verifikasi': STATUS_ID_LABEL[d.verificationStatus] || d.verificationStatus,
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Delegasi Konfercab XII');
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filenamePrefix}_${dateStamp}.xlsx`);
}

export function exportAttendanceToExcel(records: AttendanceRecord[], filenamePrefix = 'Rekap_Absensi_Konfercab_XII'): void {
  const rows = records.map((r, index) => ({
    No: index + 1,
    'No. Registrasi': r.registrationNumber,
    'Nama Delegasi': r.delegateName,
    'Asal Organisasi': r.organizationName,
    'Sesi Kegiatan': r.sessionTitle,
    Metode: r.method === 'qr_scan' ? 'Pindai QR Code' : 'Input Manual',
    Status: 'Hadir',
    'Petugas Scan': r.scannedByName,
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Absensi Konfercab XII');
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `${filenamePrefix}_${dateStamp}.xlsx`);
}

export function exportDelegatesToPDF(delegates: Delegate[]): void {
  const docPdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  docPdf.setFontSize(14);
  docPdf.text('REKAPITULASI PESERTA KONFERENSI CABANG XII', 14, 16);
  docPdf.setFontSize(10);
  docPdf.text('PC IPNU Kabupaten Majalengka — Sistem Informasi Konfercab XII', 14, 22);
  docPdf.text(`Tanggal Cetak: ${new Date().toLocaleDateString('id-ID')} | Total Data: ${delegates.length}`, 14, 28);

  let y = 38;
  docPdf.setFontSize(8);
  docPdf.setFont('helvetica', 'bold');
  docPdf.text('No', 14, y);
  docPdf.text('No. Reg', 24, y);
  docPdf.text('Nama Lengkap', 54, y);
  docPdf.text('Asal PAC / Organisasi', 114, y);
  docPdf.text('Jabatan', 176, y);
  docPdf.text('Status Utusan', 216, y);
  docPdf.text('Verifikasi', 252, y);

  y += 3;
  docPdf.line(14, y, 282, y);
  y += 5;

  docPdf.setFont('helvetica', 'normal');
  delegates.forEach((d, idx) => {
    if (y > 192) {
      docPdf.addPage();
      y = 18;
    }
    docPdf.text(String(idx + 1), 14, y);
    docPdf.text((d.registrationNumber || '-').slice(0, 16), 24, y);
    docPdf.text(d.fullName.slice(0, 32), 54, y);
    docPdf.text((d.asalPac || d.organizationName).slice(0, 32), 114, y);
    docPdf.text(d.jabatan.slice(0, 20), 176, y);
    docPdf.text(d.delegateStatus.slice(0, 18), 216, y);
    docPdf.text((STATUS_ID_LABEL[d.verificationStatus] || d.verificationStatus).slice(0, 18), 252, y);
    y += 6.5;
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  docPdf.save(`Rekap_Delegasi_Konfercab_XII_${dateStamp}.pdf`);
}
