import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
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
        0.86
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, mimeType: file.type, fileName: file.name });
    };
    img.src = objectUrl;
  });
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
    throw new Error('Ukuran berkas maksimal 10 MB.');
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

  if (preparedBlob.size > 7.5 * 1024 * 1024) {
    throw new Error('Ukuran berkas PDF maksimal 7,5 MB.');
  }

  const dataBase64 = await readFileAsBase64(preparedBlob);
  const idToken = await currentUser.getIdToken();

  const res = await fetch('/api/central-drive/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName,
      mimeType,
      dataBase64,
      category: params.category,
      organizationName: params.organizationName,
      delegateName: params.delegateName || '',
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Partial<CentralUploadResult> & {
    error?: string;
  };

  if (!res.ok || !payload.fileId || !payload.url) {
    throw new Error(
      payload.error || 'Gagal mengunggah berkas ke Drive Pusat. Silakan coba beberapa saat lagi.'
    );
  }

  // Record metadata in Firestore central_files inventory
  await setDoc(doc(db, 'central_files', payload.fileId), {
    id: payload.fileId,
    ownerUid: currentUser.uid,
    uploaderEmail: (currentUser.email || '').slice(0, 200),
    organizationId: (params.organizationId || '').slice(0, 128),
    organizationName: (params.organizationName || 'PAC IPNU Majalengka').slice(0, 160),
    delegateName: (params.delegateName || '').slice(0, 140),
    category: params.category,
    fileName: fileName.slice(0, 200),
    mimeType,
    sizeBytes: payload.sizeBytes || preparedBlob.size,
    url: payload.url.slice(0, 1000),
    driveFileId: (payload.driveFileId || '').slice(0, 200),
    driveUrl: (payload.driveUrl || '').slice(0, 1000),
    driveSynced: Boolean(payload.driveSynced),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    fileId: payload.fileId,
    url: payload.url,
    fileName,
    mimeType,
    sizeBytes: payload.sizeBytes || preparedBlob.size,
    driveFileId: payload.driveFileId || '',
    driveUrl: payload.driveUrl || '',
    driveSynced: Boolean(payload.driveSynced),
    storageProvider: payload.storageProvider || 'central_server',
  };
}
