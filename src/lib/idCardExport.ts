import JSZip from 'jszip';
import QRCode from 'qrcode';
import { Delegate } from '../types';

export type IdCardImageFormat = 'png' | 'jpg';

const CARD_WIDTH = 648; // 5.4 cm @ ~305 DPI
const CARD_HEIGHT = 1020; // 8.5 cm @ ~305 DPI
const OFFICIAL_CARD_TEMPLATE_PATH =
  '/assets/aistudio/Hijau_dan_Putih_Modern_Mahasiswa_KKN_ID_Card__54_x_85_mm__20261212_055346_0000_c2b2d8b2.png';

function sanitizeFilenamePart(value: string, fallback: string): string {
  const cleaned = (value || fallback)
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function resolveCorsSafePhotoUrl(rawUrl?: string): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname === 'drive.google.com') {
      const idFromQuery = parsed.searchParams.get('id');
      const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const driveId = idFromQuery || pathMatch?.[1];
      if (driveId && /^[a-zA-Z0-9_-]{10,120}$/.test(driveId)) {
        return `/api/central-drive/drive-thumb/${driveId}`;
      }
    }
    return trimmed;
  } catch {
    return null;
  }
}

function loadImageElement(src: string, useAnonymousCors = true): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    if (useAnonymousCors && !src.startsWith('/') && !src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitSingleLineFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  fontWeight: string,
  fontFamily: string
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 1;
  }
  return minSize;
}

export async function renderDelegateCardBlob(
  delegate: Delegate,
  format: IdCardImageFormat
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pembuatan gambar kanvas.');
  }

  // 1. Draw the exact unmodified official template PNG
  const templateImg = await loadImageElement(OFFICIAL_CARD_TEMPLATE_PATH, false);
  if (!templateImg || templateImg.naturalWidth === 0) {
    throw new Error('Gagal memuat template ID Card resmi.');
  }
  ctx.drawImage(templateImg, 0, 0, CARD_WIDTH, CARD_HEIGHT);

  // 2. Slot 1: Dynamic Participant Photo (exact rounded rect bounds on template)
  const photoX = CARD_WIDTH * 0.2574;
  const photoY = CARD_HEIGHT * 0.2796;
  const photoW = CARD_WIDTH * 0.4842;
  const photoH = CARD_HEIGHT * 0.4121;
  const photoRadius = CARD_WIDTH * 0.049;

  ctx.save();
  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, photoRadius);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip();

  const resolvedPhotoUrl = resolveCorsSafePhotoUrl(delegate.photoUrl);
  const photoImg = resolvedPhotoUrl ? await loadImageElement(resolvedPhotoUrl, true) : null;

  if (photoImg && photoImg.naturalWidth > 0) {
    const imgRatio = photoImg.naturalWidth / photoImg.naturalHeight;
    const boxRatio = photoW / photoH;
    let sx = 0;
    let sy = 0;
    let sw = photoImg.naturalWidth;
    let sh = photoImg.naturalHeight;
    if (imgRatio < boxRatio) {
      sh = photoImg.naturalWidth / boxRatio;
      sy = 0;
    } else {
      sw = photoImg.naturalHeight * boxRatio;
      sx = (photoImg.naturalWidth - sw) / 2;
    }
    ctx.drawImage(photoImg, sx, sy, sw, sh, photoX, photoY, photoW, photoH);
  } else {
    const grad = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH);
    grad.addColorStop(0, '#EAF3EE');
    grad.addColorStop(1, '#D6EAE0');
    ctx.fillStyle = grad;
    ctx.fillRect(photoX, photoY, photoW, photoH);

    const initials = delegate.fullName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('');
    ctx.fillStyle = '#16593C';
    ctx.font = '800 68px "Outfit", "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials || 'IP', photoX + photoW / 2, photoY + photoH / 2 - 14);

    ctx.fillStyle = '#3A8463';
    ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Foto Peserta', photoX + photoW / 2, photoY + photoH / 2 + 40);
  }
  ctx.restore();

  // Re-stroke exact crisp black rounded frame around photo
  drawRoundedRectPath(ctx, photoX, photoY, photoW, photoH, photoRadius);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // 3. Slot 2 & 3: White cover over placeholder text + dynamic Name & PAC/PK/PR
  const textBoxX = CARD_WIDTH * 0.1606;
  const textBoxY = CARD_HEIGHT * 0.7013;
  const textBoxW = CARD_WIDTH * 0.6322;
  const textBoxH = CARD_HEIGHT * 0.0893;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(textBoxX, textBoxY, textBoxW, textBoxH);

  const textCenterX = textBoxX + textBoxW / 2;
  const maxTextWidth = textBoxW - 16;
  const fontFamily = '"Outfit", "Plus Jakarta Sans", sans-serif';

  const displayName = (delegate.fullName || 'Peserta Konfercab XII').trim();
  const nameFontSize = fitSingleLineFontSize(
    ctx,
    displayName,
    maxTextWidth,
    31,
    18,
    '800',
    fontFamily
  );
  ctx.font = `800 ${nameFontSize}px ${fontFamily}`;
  ctx.fillStyle = '#111827';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const nameY = textBoxY + textBoxH * 0.36;
  ctx.fillText(displayName, textCenterX, nameY);
  const measuredNameWidth = Math.min(ctx.measureText(displayName).width, maxTextWidth);
  ctx.fillRect(textCenterX - measuredNameWidth / 2, nameY + nameFontSize * 0.54, measuredNameWidth, 3);

  const orgOrigin = (
    delegate.asalPac ||
    delegate.organizationName ||
    'PAC IPNU MAJALENGKA'
  )
    .trim()
    .toUpperCase();
  const orgFontSize = fitSingleLineFontSize(
    ctx,
    orgOrigin,
    maxTextWidth,
    19,
    12,
    '700',
    fontFamily
  );
  ctx.font = `700 ${orgFontSize}px ${fontFamily}`;
  ctx.fillStyle = '#2F6B4F';
  const orgY = textBoxY + textBoxH * 0.77;
  ctx.fillText(orgOrigin, textCenterX, orgY);

  // 4. Slot 4: Dynamic QR Code inside exact template QR box
  const qrX = CARD_WIDTH * 0.3472;
  const qrY = CARD_HEIGHT * 0.7982;
  const qrW = CARD_WIDTH * 0.3051;
  const qrH = CARD_HEIGHT * 0.1833;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(qrX, qrY, qrW, qrH);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(qrX, qrY, qrW, qrH);

  const isVerified = delegate.verificationStatus === 'verified';
  if (isVerified) {
    const qrPayload = JSON.stringify({
      sys: 'SIK-KONFERCAB-XII-IPNU-MJL',
      id: delegate.id,
      reg: delegate.registrationNumber || delegate.id,
      token: delegate.qrToken || delegate.id,
    });
    const qrDrawSize = Math.min(qrW, qrH) - 14;
    const qrCanvas = document.createElement('canvas');
    await QRCode.toCanvas(qrCanvas, qrPayload, {
      width: Math.round(qrDrawSize),
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#111827',
        light: '#FFFFFF',
      },
    });
    ctx.drawImage(
      qrCanvas,
      qrX + (qrW - qrDrawSize) / 2,
      qrY + (qrH - qrDrawSize) / 2,
      qrDrawSize,
      qrDrawSize
    );
  } else {
    ctx.fillStyle = '#111827';
    ctx.font = '700 15px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('QR Menunggu', qrX + qrW / 2, qrY + qrH / 2 - 10);
    ctx.fillText('Verifikasi', qrX + qrW / 2, qrY + qrH / 2 + 10);
  }

  const mime = format === 'jpg' ? 'image/jpeg' : 'image/png';
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Gagal menghasilkan file gambar ID Card.'));
          return;
        }
        resolve(blob);
      },
      mime,
      format === 'jpg' ? 0.95 : undefined
    );
  });
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadSingleDelegateCard(
  delegate: Delegate,
  format: IdCardImageFormat
): Promise<void> {
  const blob = await renderDelegateCardBlob(delegate, format);
  const regPart = sanitizeFilenamePart(delegate.registrationNumber || 'PESERTA', 'PESERTA');
  const namePart = sanitizeFilenamePart(delegate.fullName, 'DELEGASI');
  triggerBlobDownload(blob, `IDCard_${regPart}_${namePart}.${format}`);
}

export async function downloadBulkDelegateCardsZip(
  delegates: Delegate[],
  format: IdCardImageFormat,
  onProgress?: (completed: number, total: number) => void
): Promise<number> {
  if (delegates.length === 0) {
    throw new Error('Tidak ada data peserta untuk diunduh.');
  }

  const zip = new JSZip();
  const folderName = `ID_Card_Peserta_Konfercab_XII_${format.toUpperCase()}`;
  const folder = zip.folder(folderName) || zip;

  for (let i = 0; i < delegates.length; i++) {
    const del = delegates[i];
    const blob = await renderDelegateCardBlob(del, format);
    const indexStr = String(i + 1).padStart(3, '0');
    const regPart = sanitizeFilenamePart(del.registrationNumber || 'BELUM_VERIF', 'PESERTA');
    const namePart = sanitizeFilenamePart(del.fullName, 'DELEGASI');
    const orgPart = sanitizeFilenamePart(del.asalPac || del.organizationName, 'PAC');
    const fileName = `${indexStr}_${regPart}_${namePart}_${orgPart}.${format}`;
    folder.file(fileName, blob);
    onProgress?.(i + 1, delegates.length);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `${folderName}.zip`);
  return delegates.length;
}
