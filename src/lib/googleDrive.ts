import {
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { auth, driveGoogleProvider } from './firebase';

// In-memory access token cache (never stored in localStorage or sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveEmail: string | null = null;

onAuthStateChanged(auth, (user) => {
  if (!user) {
    cachedDriveAccessToken = null;
    cachedDriveEmail = null;
  }
});

export function getDriveTokenInMemory(): string | null {
  return cachedDriveAccessToken;
}

export function getConnectedDriveEmail(): string | null {
  return cachedDriveEmail;
}

export function clearDriveToken(): void {
  cachedDriveAccessToken = null;
  cachedDriveEmail = null;
}

export async function connectGoogleDrive(): Promise<{
  accessToken: string;
  email: string | null;
}> {
  const currentUser = auth.currentUser;
  let result;

  try {
    if (currentUser) {
      const hasGoogleLinked = currentUser.providerData.some(
        (p) => p.providerId === 'google.com'
      );
      if (hasGoogleLinked) {
        result = await reauthenticateWithPopup(currentUser, driveGoogleProvider);
      } else {
        try {
          result = await linkWithPopup(currentUser, driveGoogleProvider);
        } catch (linkErr: unknown) {
          const linkCode = (linkErr as { code?: string })?.code;
          if (linkCode === 'auth/provider-already-linked') {
            result = await reauthenticateWithPopup(currentUser, driveGoogleProvider);
          } else {
            throw linkErr;
          }
        }
      }
    } else {
      result = await signInWithPopup(auth, driveGoogleProvider);
    }
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup Google diblokir oleh browser. Izinkan popup untuk situs ini lalu klik tombol hubungkan lagi.'
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Login Google belum diaktifkan di Firebase Console > Authentication > Sign-in method. Anda juga bisa menggunakan metode Apps Script Drive Pusat di bawah.'
      );
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'Domain ini belum terdaftar di Firebase Console > Authentication > Settings > Authorized domains.'
      );
    }
    if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
      throw new Error(
        'Akun Google ini sudah terhubung dengan akun pengguna lain. Gunakan akun Google khusus Drive Pusat atau gunakan metode Apps Script di bawah.'
      );
    }
    if (code === 'auth/user-mismatch') {
      throw new Error(
        'Pilih akun Google yang sama dengan akun Google yang terhubung pada sesi admin ini.'
      );
    }
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Jendela persetujuan Google Drive ditutup sebelum selesai.');
    }
    throw err;
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Gagal mendapatkan token akses Google Drive. Silakan coba lagi.');
  }

  cachedDriveAccessToken = credential.accessToken;
  cachedDriveEmail = result.user.email || currentUser?.email || null;
  return { accessToken: cachedDriveAccessToken, email: cachedDriveEmail };
}

async function ensureFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const escaped = folderName.replace(/'/g, "\\'");
  const parentClause = parentId ? ` and '${parentId}' in parents` : '';
  const query = encodeURIComponent(
    `name = '${escaped}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`
  );
  const searchRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)&spaces=drive`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (searchRes.status === 401) {
    clearDriveToken();
    throw new Error('Sesi akses Google Drive berakhir. Silakan hubungkan kembali Google Drive.');
  }

  if (searchRes.ok) {
    const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
    if (searchData.files && searchData.files.length > 0) {
      return searchData.files[0].id;
    }
  }

  const createPayload: { name: string; mimeType: string; parents?: string[] } = {
    name: folderName,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) createPayload.parents = [parentId];

  const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(createPayload),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Gagal membuat folder di Google Drive: ${errText}`);
  }

  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export interface DriveUploadResult {
  id: string;
  name: string;
  url: string;
  webViewLink: string;
}

export async function uploadBlobToGoogleDrive(
  blob: Blob,
  fileName: string,
  mimeType: string,
  subfolderName?: string
): Promise<DriveUploadResult> {
  let token = getDriveTokenInMemory();
  if (!token) {
    const connected = await connectGoogleDrive();
    token = connected.accessToken;
  }

  const rootFolderId = await ensureFolder(token, 'Drive Pusat SIK Konfercab XII IPNU Majalengka');
  const targetFolderId = subfolderName
    ? await ensureFolder(token, subfolderName, rootFolderId)
    : rootFolderId;

  const metadata = {
    name: fileName,
    parents: [targetFolderId],
  };

  const formData = new FormData();
  formData.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  formData.append('file', blob, fileName);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,mimeType',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    }
  );

  if (uploadRes.status === 401) {
    clearDriveToken();
    throw new Error('Token Google Drive kedaluwarsa. Klik hubungkan Google Drive lalu coba lagi.');
  }

  if (!uploadRes.ok) {
    const errBody = await uploadRes.text();
    throw new Error(`Gagal mengunggah berkas ke Google Drive: ${errBody}`);
  }

  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    webViewLink?: string;
    mimeType?: string;
  };

  await fetch(`https://www.googleapis.com/drive/v3/files/${uploaded.id}/permissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      role: 'reader',
      type: 'anyone',
    }),
  });

  const webViewLink =
    uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`;
  const isImage = mimeType.startsWith('image/');
  const url = isImage
    ? `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w800`
    : webViewLink;

  return {
    id: uploaded.id,
    name: fileName,
    url,
    webViewLink,
  };
}

export async function uploadFileToGoogleDrive(
  file: File,
  prefixLabel: string
): Promise<DriveUploadResult> {
  const safePrefix = prefixLabel.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safePrefix}_${Date.now()}_${file.name}`;
  return uploadBlobToGoogleDrive(file, fileName, file.type);
}
