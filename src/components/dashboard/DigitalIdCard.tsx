import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Download, Printer, ShieldCheck } from 'lucide-react';
import { downloadSingleDelegateCard, IdCardImageFormat } from '../../lib/idCardExport';
import { Delegate } from '../../types';

interface DigitalIdCardProps {
  delegate: Delegate;
  allowPrint?: boolean;
}

const OFFICIAL_CARD_TEMPLATE_PATH =
  '/assets/aistudio/Hijau_dan_Putih_Modern_Mahasiswa_KKN_ID_Card__54_x_85_mm__20261212_055346_0000_c2b2d8b2.png';

export const DigitalIdCard: React.FC<DigitalIdCardProps> = ({ delegate, allowPrint = true }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [downloadingFmt, setDownloadingFmt] = useState<IdCardImageFormat | null>(null);

  useEffect(() => {
    setImgFailed(false);
  }, [delegate.id, delegate.photoUrl]);

  const isVerified = delegate.verificationStatus === 'verified';
  const qrPayload = JSON.stringify({
    sys: 'SIK-KONFERCAB-XII-IPNU-MJL',
    id: delegate.id,
    reg: delegate.registrationNumber || delegate.id,
    token: delegate.qrToken || delegate.id,
  });

  const initials = delegate.fullName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

  const orgOrigin = (
    delegate.asalPac ||
    delegate.organizationName ||
    'PAC IPNU MAJALENGKA'
  ).toUpperCase();

  const handleCopyCode = async () => {
    const code = delegate.registrationNumber || delegate.qrToken || delegate.id;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleDownloadImage = async (fmt: IdCardImageFormat) => {
    setDownloadingFmt(fmt);
    try {
      await downloadSingleDelegateCard(delegate, fmt);
    } finally {
      setDownloadingFmt(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Exact Unmodified 5,4 x 8,5 cm Official ID Card Template with Dynamic Slots */}
      <div
        id="printable-id-card"
        className="relative w-full max-w-[378px] aspect-[54/85] mx-auto bg-white overflow-hidden shadow-[0_22px_50px_-14px_rgba(6,78,53,0.22)] select-none"
      >
        {/* Base Official Template Image (100% Unaltered) */}
        <img
          src={OFFICIAL_CARD_TEMPLATE_PATH}
          alt="Template Resmi ID Card Peserta Konfercab XII IPNU Majalengka"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-fill pointer-events-none"
        />

        {/* Slot 1: Dynamic Participant Photo */}
        <div className="absolute left-[25.74%] top-[27.96%] w-[48.42%] h-[41.21%] rounded-[18px] sm:rounded-[20px] border-[2px] border-[#111827] bg-white overflow-hidden flex items-center justify-center">
          {delegate.photoUrl && !imgFailed ? (
            <img
              src={delegate.photoUrl}
              alt={delegate.fullName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-top"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#EAF3EE] to-[#D6EAE0] flex flex-col items-center justify-center">
              <span className="font-display font-extrabold text-3xl text-[#16593C]">
                {initials || 'IP'}
              </span>
              <span className="text-[10px] font-semibold text-[#3A8463] mt-1">Foto Peserta</span>
            </div>
          )}
        </div>

        {/* Slot 2 & 3: Dynamic Participant Name & Asal PAC/PK/PR */}
        <div className="absolute left-[16.06%] top-[70.13%] w-[63.22%] h-[8.93%] bg-white flex flex-col items-center justify-center text-center px-1 overflow-hidden">
          <h3 className="font-display font-extrabold text-[15px] sm:text-[17.5px] leading-[1.12] text-[#111827] underline decoration-[#111827] decoration-[2px] underline-offset-[2px] truncate max-w-full">
            {delegate.fullName}
          </h3>
          <p className="font-display font-bold text-[9.5px] sm:text-[11px] tracking-[0.02em] text-[#2F6B4F] uppercase mt-[3px] leading-tight truncate max-w-full">
            {orgOrigin}
          </p>
        </div>

        {/* Slot 4: Dynamic QR Code */}
        <div className="absolute left-[34.72%] top-[79.82%] w-[30.51%] h-[18.33%] bg-white border-[2px] border-[#111827] p-1 flex items-center justify-center overflow-hidden">
          {isVerified ? (
            <QRCodeSVG
              value={qrPayload}
              size={104}
              level="M"
              fgColor="#111827"
              bgColor="#FFFFFF"
              className="w-full h-full"
            />
          ) : (
            <div className="text-center px-1 space-y-0.5">
              <ShieldCheck className="w-5 h-5 text-[#448D6B] mx-auto" />
              <p className="text-[8px] font-bold leading-tight text-[#111827]">
                Menunggu Verifikasi
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Size Info & Action Controls Below Card */}
      <div className="no-print space-y-3">
        <p className="text-center text-[11px] font-medium text-[#17251F]/55">
          Ukuran cetak resmi ID Card: 5,4 × 8,5 cm (648 × 1020 px)
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {delegate.registrationNumber && (
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-[#087443]/20 text-[#064E35] text-xs font-semibold hover:bg-[#F5F8F6] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-[#087443]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedCode ? 'Disalin' : delegate.registrationNumber}
            </button>
          )}

          <button
            type="button"
            disabled={downloadingFmt !== null}
            onClick={() => void handleDownloadImage('png')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-[#087443]/25 text-[#064E35] text-xs font-semibold hover:bg-[#EAF3EE] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {downloadingFmt === 'png' ? 'Membuat PNG...' : 'Unduh PNG'}
          </button>

          <button
            type="button"
            disabled={downloadingFmt !== null}
            onClick={() => void handleDownloadImage('jpg')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-[#087443]/25 text-[#064E35] text-xs font-semibold hover:bg-[#EAF3EE] transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {downloadingFmt === 'jpg' ? 'Membuat JPG...' : 'Unduh JPG'}
          </button>

          {allowPrint && isVerified && (
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#087443] text-white text-xs font-semibold hover:bg-[#064E35] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak PDF (5,4 × 8,5 cm)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
