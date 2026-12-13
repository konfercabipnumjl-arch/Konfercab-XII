import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

export interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelRes {
  status: (code: number) => VercelRes;
  setHeader: (name: string, value: string) => void;
  json: (data: unknown) => void;
  send: (body: string | Buffer) => void;
}

export const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

export const CATEGORY_SUBFOLDERS: Record<string, string> = {
  foto_peserta: 'Foto Peserta',
  surat_mandat: 'Surat Mandat Resmi',
  surat_pengesahan: 'SP - Surat Pengesahan',
};

const FALLBACK_FIREBASE_CONFIG: FirebaseAppletConfig = {
  projectId: 'gen-lang-client-0171876516',
  apiKey: 'AIzaSyAgy46i_GRL87EUgHYR2kxwqNzCDcnjTjA',
  firestoreDatabaseId: 'ai-studio-31a0cab1-9032-493a-b087-ffd95919d53b',
};

export function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const raw = fs.readFileSync(cfgPath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
      if (parsed.projectId && parsed.apiKey) {
        return {
          projectId: parsed.projectId,
          apiKey: parsed.apiKey,
          firestoreDatabaseId:
            parsed.firestoreDatabaseId || FALLBACK_FIREBASE_CONFIG.firestoreDatabaseId,
        };
      }
    }
  } catch {
    // Fallback to public client config when serverless bundle omits root JSON
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || FALLBACK_FIREBASE_CONFIG.projectId,
    apiKey: process.env.FIREBASE_API_KEY || FALLBACK_FIREBASE_CONFIG.apiKey,
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID || FALLBACK_FIREBASE_CONFIG.firestoreDatabaseId,
  };
}

export function isValidSafeId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,128}$/.test(id);
}

export function sanitizeFileName(rawName: string, fallbackExt: string): string {
  const base = path
    .basename(rawName || 'berkas')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 90);
  return base || `berkas${fallbackExt}`;
}

export function isValidAppsScriptUrl(rawUrl: string): boolean {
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

export function extractHeaderString(
  headerVal: string | string[] | undefined
): string | undefined {
  if (Array.isArray(headerVal)) return headerVal[0];
  return headerVal;
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined,
  apiKey: string
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) return null;

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) return null;

  const data = (await res.json()) as {
    users?: { localId?: string; email?: string; emailVerified?: boolean }[];
  };
  const user = data.users?.[0];
  if (!user?.localId) return null;

  return {
    uid: user.localId,
    email: user.email || '',
    emailVerified: Boolean(user.emailVerified),
  };
}

export async function fetchConfiguredAppsScriptUrl(
  cfg: FirebaseAppletConfig
): Promise<string | null> {
  const envUrl = process.env.CENTRAL_DRIVE_SCRIPT_URL?.trim();
  if (envUrl && isValidAppsScriptUrl(envUrl)) {
    return envUrl;
  }

  try {
    const dbId = cfg.firestoreDatabaseId || 'ai-studio-31a0cab1-9032-493a-b087-ffd95919d53b';
    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(dbId)}/documents/system_settings/konfercab_config`;
    const res = await fetch(docUrl);
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      fields?: { centralDriveScriptUrl?: { stringValue?: string } };
    };
    const configured = payload.fields?.centralDriveScriptUrl?.stringValue?.trim();
    if (configured && isValidAppsScriptUrl(configured)) {
      return configured;
    }
  } catch (err) {
    console.warn('Gagal membaca konfigurasi centralDriveScriptUrl:', err);
  }
  return null;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getServiceAccountAccessToken(saJsonRaw: string): Promise<string | null> {
  try {
    const sa = JSON.parse(saJsonRaw) as {
      client_email?: string;
      private_key?: string;
    };
    if (!sa.client_email || !sa.private_key) return null;

    const now = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claimSet = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/drive.file',
        aud: 'https://oauth2.googleapis.com/token',
        exp: now + 3600,
        iat: now,
      })
    );

    const unsignedToken = `${header}.${claimSet}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsignedToken);
    const signature = base64UrlEncode(signer.sign(sa.private_key));
    const jwt = `${unsignedToken}.${signature}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: jwt,
      }),
    });
    if (!tokenRes.ok) return null;
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    return tokenJson.access_token || null;
  } catch (err) {
    console.warn('Gagal membuat token Service Account Drive:', err);
    return null;
  }
}

export async function uploadToGoogleDriveViaServiceAccount(params: {
  saJsonRaw: string;
  parentFolderId?: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ id: string; webViewLink: string; url: string } | null> {
  const token = await getServiceAccountAccessToken(params.saJsonRaw);
  if (!token) return null;

  const metadata: { name: string; parents?: string[] } = {
    name: params.fileName,
  };
  if (params.parentFolderId) {
    metadata.parents = [params.parentFolderId];
  }

  const boundary = `sik_boundary_${crypto.randomBytes(8).toString('hex')}`;
  const part1 = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
      metadata
    )}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`
  );
  const part2 = Buffer.from(`\r\n--${boundary}--`);
  const bodyBuffer = Buffer.concat([part1, params.buffer, part2]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: bodyBuffer,
    }
  );
  if (!uploadRes.ok) return null;

  const uploaded = (await uploadRes.json()) as { id: string; webViewLink?: string };
  await fetch(`https://www.googleapis.com/drive/v3/files/${uploaded.id}/permissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  });

  const webViewLink =
    uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`;
  const isImage = params.mimeType.startsWith('image/');
  const url = isImage
    ? `https://drive.google.com/thumbnail?id=${uploaded.id}&sz=w800`
    : webViewLink;

  return { id: uploaded.id, webViewLink, url };
}

export async function uploadToCentralAppsScript(params: {
  scriptUrl: string;
  fileName: string;
  mimeType: string;
  dataBase64: string;
  subfolderName: string;
}): Promise<{ id: string; webViewLink: string; url: string } | null> {
  try {
    const res = await fetch(params.scriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

export async function fetchCentralFileBlobFromFirestore(
  cfg: FirebaseAppletConfig,
  fileId: string
): Promise<{ fileName: string; mimeType: string; buffer: Buffer } | null> {
  if (!isValidSafeId(fileId)) return null;
  const dbId = cfg.firestoreDatabaseId || 'ai-studio-31a0cab1-9032-493a-b087-ffd95919d53b';
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/central_file_blobs/${encodeURIComponent(fileId)}`;

  const metaRes = await fetch(baseUrl);
  if (!metaRes.ok) return null;

  const metaDoc = (await metaRes.json()) as {
    fields?: {
      fileName?: { stringValue?: string };
      mimeType?: { stringValue?: string };
      totalChunks?: { integerValue?: string; doubleValue?: number };
    };
  };
  const fields = metaDoc.fields;
  if (!fields?.mimeType?.stringValue || !ALLOWED_MIME_TYPES[fields.mimeType.stringValue]) {
    return null;
  }

  const totalChunks = Number(
    fields.totalChunks?.integerValue ?? fields.totalChunks?.doubleValue ?? 0
  );
  if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > 20) {
    return null;
  }

  const chunkIndexes = Array.from({ length: totalChunks }, (_, idx) => idx);
  const chunkStrings = await Promise.all(
    chunkIndexes.map(async (idx) => {
      const chunkRes = await fetch(`${baseUrl}/chunks/${idx}`);
      if (!chunkRes.ok) return null;
      const chunkDoc = (await chunkRes.json()) as {
        fields?: { dataBase64?: { stringValue?: string } };
      };
      return chunkDoc.fields?.dataBase64?.stringValue || null;
    })
  );

  if (chunkStrings.some((c) => !c)) return null;
  const fullBase64 = chunkStrings.join('');
  const buffer = Buffer.from(fullBase64, 'base64');
  if (buffer.length === 0) return null;

  return {
    fileName: fields.fileName?.stringValue || `berkas_${fileId}`,
    mimeType: fields.mimeType.stringValue,
    buffer,
  };
}
