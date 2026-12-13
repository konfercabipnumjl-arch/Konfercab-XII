import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { CentralFileCategory } from '../types';

export interface CentralUploadResult {
  fileId: string;
  url: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  driveFileId: string;
  driveUrl: string;
  driveSynced: boolean;
  storageProvider: string;
}

const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CHUNK_BASE64_LENGTH = 520_000; // Divisible by 4, ~390 KB binary per Firestore chunk
const MAX_PDF_BYTES = 4.2 * 1024 * 1024; // Fits cleanly within Vercel serverless response limits

const CATEGORY_SUBFOLDERS: Record<CentralFileCategory, string> = {
  foto_peserta: 'Foto Peserta',
  surat_mandat: 'Surat Mandat Resmi',
  surat_pengesahan: 'SP - Surat Pengesahan',
};

function createHighEntropyFileId(): string {
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `cf_${Date.now().toString(36)}_${hex}`;
}

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const base64 = res.includes(',') ? res.split(',')[1] || '' : res;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Gagal membaca berkas dari perangkat Anda.'));
    reader.readAsDataURL(file);
  });
}

async function optimizeImageFile(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  fileName: string;
}> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return { blob: file, mimeType: file.type, fileName: file.name };
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1100;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: file, mimeType: file.type, fileName: file.name });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (converted) => {
          if (!converted) {
            resolve({ blob: file, mimeType: file.type, fileName: file.name });
            return;
          }
          const nextName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
          resolve({ blob: converted, mimeType: 'image/jpeg', fileName: nextName });
        },
        'image/jpeg',
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: file.type, fileName: file.name });
    };
    img.src = objectUrl;
  });
}

function isValidAppsScriptUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/')
    );
  } catch {
    return false;
  }
}

async function tryBrowserAppsScriptUpload(params: {
  scriptUrl: string;
  fileName: string;
  mimeType: string;
  dataBase64: string;
  subfolderName: string;
}): Promise<{ id: string; webViewLink: string; url: string } | null> {
  try {
    const res = await fetch(params.scriptUrl, {
      method: 'POST',
      // Use text/plain to avoid CORS preflight failures on Google Apps Script Web Apps
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        fileName: params.fileName,
        mimeType: params.mimeType,
        dataBase64: params.dataBase64,
        folderName: 'Drive Pusat SIK Konfercab XII IPNU Majalengka',
        subfolderName: params.subfolderName,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      id?: string;
      webViewLink?: string;
      url?: string;
    };
    if (!data.ok || !data.id) return null;

    const webViewLink =
      data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`;
    const isImage = params.mimeType.startsWith('image/');
    const url =
      data.url ||
      (isImage ? `https://drive.google.com/thumbnail?id=${data.id}&sz=w800` : webViewLink);
    return { id: data.id, webViewLink, url };
  } catch {
    return null;
  }
}

export async function uploadToCentralDrive(params: {
  file: File;
  category: CentralFileCategory;
  organizationId?: string;
  organizationName: string;
  delegateName?: string;
}): Promise<CentralUploadResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk akun terlebih dahulu sebelum mengunggah berkas.');
  }

  let detectedMime = (params.file.type || '').toLowerCase().trim();
  if (detectedMime === 'image/jpg') {
    detectedMime = 'image/jpeg';
  }
  if (!detectedMime) {
    const lowerName = params.file.name.toLowerCase();
    if (lowerName.endsWith('.pdf')) detectedMime = 'application/pdf';
    else if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) detectedMime = 'image/jpeg';
    else if (lowerName.endsWith('.png')) detectedMime = 'image/png';
    else if (lowerName.endsWith('.webp')) detectedMime = 'image/webp';
  }

  const isPdf = detectedMime === 'application/pdf';
  const isImage = ALLOWED_IMAGE_TYPES.includes(detectedMime);

  if (params.category === 'foto_peserta' && !isImage) {
    throw new Error('Foto peserta harus berupa file gambar JPG, PNG, atau WEBP.');
  }
  if (!isPdf && !isImage) {
    throw new Error('Berkas harus berformat PDF, JPG, PNG, atau WEBP.');
  }
  if (params.file.size > 10 * 1024 * 1024) {
    throw new Error('Ukuran berkas awal maksimal 10 MB.');
  }

  let preparedBlob: Blob = params.file;
  let mimeType = detectedMime;
  let fileName = params.file.name;

  if (isImage) {
    const optimized = await optimizeImageFile(params.file);
    preparedBlob = optimized.blob;
    mimeType = optimized.mimeType;
    fileName = optimized.fileName;
  }

  if (preparedBlob.size === 0 || preparedBlob.size > MAX_PDF_BYTES) {
    throw new Error(
      'Ukuran berkas maksimal 4,2 MB. Untuk dokumen PDF besar, silakan kompres PDF terlebih dahulu.'
    );
  }

  const dataBase64 = await readFileAsBase64(preparedBlob);
  if (!dataBase64) {
    throw new Error('Berkas kosong atau gagal dibaca.');
  }

  const fileId = createHighEntropyFileId();
  const safeFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'berkas';
  const chunks: string[] = [];
  for (let i = 0; i < dataBase64.length; i += CHUNK_BASE64_LENGTH) {
    chunks.push(dataBase64.slice(i, i + CHUNK_BASE64_LENGTH));
  }
  if (chunks.length > 20) {
    throw new Error('Ukuran berkas melebihi kapasitas unggahan cloud.');
  }

  // 1. Store persistently in Cloud Firestore (works on Vercel, static hosting, & Express)
  await setDoc(doc(db, 'central_file_blobs', fileId), {
    id: fileId,
    ownerUid: currentUser.uid,
    fileName: safeFileName,
    mimeType,
    sizeBytes: preparedBlob.size,
    totalChunks: chunks.length,
    createdAt: serverTimestamp(),
  });

  await Promise.all(
    chunks.map((chunkData, idx) =>
      setDoc(doc(db, 'central_file_blobs', fileId, 'chunks', String(idx)), {
        index: idx,
        dataBase64: chunkData,
        createdAt: serverTimestamp(),
      })
    )
  );

  // 2. Best-effort automatic Google Drive sync (Apps Script or Server Service Account)
  let finalUrl = `/api/central-drive/files/${fileId}`;
  let driveFileId = '';
  let driveUrl = '';
  let driveSynced = false;
  let storageProvider = 'firestore_cloud';

  try {
    const settingSnap = await getDoc(doc(db, 'system_settings', 'konfercab_config'));
    const scriptUrl = settingSnap.exists()
      ? String((settingSnap.data() as { centralDriveScriptUrl?: string }).centralDriveScriptUrl || '').trim()
      : '';

    const orgPrefix = (params.organizationName || 'PAC')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 40);
    const storedDisplayName = `${orgPrefix}_${params.category}_${safeFileName}`;
    const subfolderName = CATEGORY_SUBFOLDERS[params.category] || 'Dokumen Konfercab';

    if (scriptUrl && isValidAppsScriptUrl(scriptUrl)) {
      const scriptUploaded = await tryBrowserAppsScriptUpload({
        scriptUrl,
        fileName: storedDisplayName,
        mimeType,
        dataBase64,
        subfolderName,
      });
      if (scriptUploaded) {
        finalUrl = scriptUploaded.url;
        driveFileId = scriptUploaded.id;
        driveUrl = scriptUploaded.webViewLink;
        driveSynced = true;
        storageProvider = 'google_drive_script';
      }
    }

    // If not synced via Apps Script yet and small enough for serverless API, try server bridge
    if (!driveSynced && dataBase64.length <= 2_800_000) {
      const idToken = await currentUser.getIdToken();
      const apiRes = await fetch('/api/central-drive/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          fileId,
          fileName: safeFileName,
          mimeType,
          dataBase64,
          category: params.category,
          organizationName: params.organizationName,
          delegateName: params.delegateName || '',
        }),
      }).catch(() => null);

      if (apiRes && apiRes.ok) {
        const apiJson = (await apiRes.json().catch(() => ({}))) as Partial<CentralUploadResult>;
        if (apiJson.driveSynced && apiJson.url) {
          finalUrl = apiJson.url;
          driveFileId = apiJson.driveFileId || '';
          driveUrl = apiJson.driveUrl || '';
          driveSynced = true;
          storageProvider = apiJson.storageProvider || 'google_drive_server';
        }
      }
    }
  } catch {
    // Non-blocking: cloud Firestore storage already succeeded
  }

  // 3. Record metadata in Firestore central_files inventory
  await setDoc(doc(db, 'central_files', fileId), {
    id: fileId,
    ownerUid: currentUser.uid,
    uploaderEmail: (currentUser.email || '').slice(0, 200),
    organizationId: (params.organizationId || '').slice(0, 128),
    organizationName: (params.organizationName || 'PAC IPNU Majalengka').slice(0, 160),
    delegateName: (params.delegateName || '').slice(0, 140),
    category: params.category,
    fileName: safeFileName.slice(0, 200),
    mimeType,
    sizeBytes: preparedBlob.size,
    url: finalUrl.slice(0, 1000),
    driveFileId: driveFileId.slice(0, 200),
    driveUrl: driveUrl.slice(0, 1000),
    driveSynced,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    fileId,
    url: finalUrl,
    fileName: safeFileName,
    mimeType,
    sizeBytes: preparedBlob.size,
    driveFileId,
    driveUrl,
    driveSynced,
    storageProvider,
  };
}

export async function fetchCentralFileBlob(fileId: string, fallbackUrl?: string): Promise<Blob> {
  if (fallbackUrl) {
    try {
      const resp = await fetch(fallbackUrl);
      if (resp.ok) {
        return await resp.blob();
      }
    } catch {
      // Fallback to direct Firestore chunk reconstruction below
    }
  }

  const metaSnap = await getDoc(doc(db, 'central_file_blobs', fileId));
  if (!metaSnap.exists()) {
    throw new Error('Berkas tidak ditemukan di penyimpanan Drive Pusat.');
  }

  const meta = metaSnap.data() as { mimeType: string; totalChunks: number };
  const chunkSnaps = await Promise.all(
    Array.from({ length: meta.totalChunks }, (_, idx) =>
      getDoc(doc(db, 'central_file_blobs', fileId, 'chunks', String(idx)))
    )
  );

  const base64Str = chunkSnaps
    .map((s) => (s.exists() ? String((s.data() as { dataBase64: string }).dataBase64) : ''))
    .join('');
  if (!base64Str) {
    throw new Error('Data biner berkas tidak lengkap.');
  }

  const binary = atob(base64Str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: meta.mimeType });
}
