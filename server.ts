import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import dotenv from 'dotenv';

dotenv.config();

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface DriveUploadResponse {
  fileId: string;
  url: string;
  driveFileId: string;
  driveUrl: string;
  driveSynced: boolean;
  storageProvider: 'google_drive_service_account' | 'google_drive_script' | 'central_server';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

const PORT = 3000;
const CENTRAL_DRIVE_DIR = path.resolve(process.cwd(), 'data', 'central-drive');
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024; // 8 MB

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

const CATEGORY_SUBFOLDERS: Record<string, string> = {
  foto_peserta: 'Foto Peserta',
  surat_mandat: 'Surat Mandat Resmi',
  surat_pengesahan: 'SP - Surat Pengesahan',
};

function loadFirebaseConfig(): FirebaseAppletConfig {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf-8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

function ensureStorageDir(): void {
  fs.mkdirSync(CENTRAL_DRIVE_DIR, { recursive: true });
}

function sanitizeFileName(rawName: string, fallbackExt: string): string {
  const base = path
    .basename(rawName || 'berkas')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 90);
  return base || `berkas${fallbackExt}`;
}

function isValidSafeId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,96}$/.test(id);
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

async function verifyFirebaseIdToken(
  authHeader: string | undefined,
  apiKey: string
): Promise<VerifiedFirebaseUser | null> {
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

async function fetchConfiguredAppsScriptUrl(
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

async function uploadToGoogleDriveViaServiceAccount(params: {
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

async function uploadToCentralAppsScript(params: {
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
  } catch (err) {
    console.warn('Pengiriman ke Google Apps Script Drive Pusat gagal, beralih ke penyimpanan server pusat:', err);
    return null;
  }
}

async function fetchCentralFileBlobFromFirestore(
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

async function startServer() {
  ensureStorageDir();
  const firebaseCfg = loadFirebaseConfig();
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'sik-konfercab-central-drive' });
  });

  app.post('/api/central-drive/upload', async (req, res) => {
    try {
      const verifiedUser = await verifyFirebaseIdToken(
        req.headers.authorization,
        firebaseCfg.apiKey
      );
      if (!verifiedUser || !verifiedUser.emailVerified) {
        res.status(401).json({
          error: 'Sesi pengguna belum terautentikasi atau email belum terverifikasi.',
        });
        return;
      }

      const body = (req.body || {}) as {
        fileId?: string;
        fileName?: string;
        mimeType?: string;
        dataBase64?: string;
        category?: string;
        organizationName?: string;
        delegateName?: string;
      };

      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
      const ext = ALLOWED_MIME_TYPES[mimeType];
      if (!ext) {
        res.status(400).json({
          error: 'Format berkas harus JPG, PNG, WEBP, atau PDF.',
        });
        return;
      }

      if (typeof body.dataBase64 !== 'string' || !body.dataBase64.trim()) {
        res.status(400).json({ error: 'Konten berkas tidak ditemukan.' });
        return;
      }

      const cleanedBase64 = body.dataBase64.includes(',')
        ? body.dataBase64.split(',').pop() || ''
        : body.dataBase64;
      const fileBuffer = Buffer.from(cleanedBase64, 'base64');

      if (fileBuffer.length === 0 || fileBuffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({
          error: 'Ukuran berkas harus lebih dari 0 byte dan maksimal 8 MB.',
        });
        return;
      }

      const categoryKey =
        typeof body.category === 'string' && CATEGORY_SUBFOLDERS[body.category]
          ? body.category
          : 'dokumen';
      const subfolderName = CATEGORY_SUBFOLDERS[categoryKey] || 'Dokumen Konfercab';
      const orgPrefix =
        typeof body.organizationName === 'string' && body.organizationName.trim()
          ? body.organizationName.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40)
          : 'PAC';
      const safeOriginal = sanitizeFileName(body.fileName || `berkas${ext}`, ext);
      const storedDisplayName = `${orgPrefix}_${categoryKey}_${safeOriginal}`;
      const fileId =
        typeof body.fileId === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(body.fileId)
          ? body.fileId
          : `cf_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;

      // 1. Always store a local central server copy so preview/download works reliably
      const binPath = path.resolve(CENTRAL_DRIVE_DIR, `${fileId}${ext}`);
      const metaPath = path.resolve(CENTRAL_DRIVE_DIR, `${fileId}.meta.json`);
      if (
        !binPath.startsWith(CENTRAL_DRIVE_DIR + path.sep) ||
        !metaPath.startsWith(CENTRAL_DRIVE_DIR + path.sep)
      ) {
        res.status(400).json({ error: 'ID berkas tidak valid.' });
        return;
      }

      fs.writeFileSync(binPath, fileBuffer);
      fs.writeFileSync(
        metaPath,
        JSON.stringify({
          fileId,
          ownerUid: verifiedUser.uid,
          uploaderEmail: verifiedUser.email,
          fileName: safeOriginal,
          storedName: storedDisplayName,
          mimeType,
          ext,
          sizeBytes: fileBuffer.length,
          category: categoryKey,
          createdAt: new Date().toISOString(),
        })
      );

      let responsePayload: DriveUploadResponse = {
        fileId,
        url: `/api/central-drive/files/${fileId}`,
        driveFileId: '',
        driveUrl: '',
        driveSynced: false,
        storageProvider: 'central_server',
        fileName: safeOriginal,
        mimeType,
        sizeBytes: fileBuffer.length,
      };

      // 2. Priority A: Service Account Central Google Drive (if configured via env)
      const saJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
      if (saJson) {
        const saUploaded = await uploadToGoogleDriveViaServiceAccount({
          saJsonRaw: saJson,
          parentFolderId: process.env.GOOGLE_DRIVE_FOLDER_ID?.trim() || undefined,
          fileName: storedDisplayName,
          mimeType,
          buffer: fileBuffer,
        });
        if (saUploaded) {
          responsePayload = {
            ...responsePayload,
            url: saUploaded.url,
            driveFileId: saUploaded.id,
            driveUrl: saUploaded.webViewLink,
            driveSynced: true,
            storageProvider: 'google_drive_service_account',
          };
          res.json(responsePayload);
          return;
        }
      }

      // 3. Priority B: Apps Script Central Drive Bridge (configured by Admin)
      const scriptUrl = await fetchConfiguredAppsScriptUrl(firebaseCfg);
      if (scriptUrl) {
        const scriptUploaded = await uploadToCentralAppsScript({
          scriptUrl,
          fileName: storedDisplayName,
          mimeType,
          dataBase64: cleanedBase64,
          subfolderName,
        });
        if (scriptUploaded) {
          responsePayload = {
            ...responsePayload,
            url: scriptUploaded.url,
            driveFileId: scriptUploaded.id,
            driveUrl: scriptUploaded.webViewLink,
            driveSynced: true,
            storageProvider: 'google_drive_script',
          };
        }
      }

      res.json(responsePayload);
    } catch (err) {
      console.error('Error upload central drive:', err);
      res.status(500).json({
        error: 'Terjadi kesalahan saat menyimpan berkas ke Drive Pusat.',
      });
    }
  });

  app.get('/api/central-drive/files/:fileId', async (req, res) => {
    try {
      const fileId = req.params.fileId;
      if (!isValidSafeId(fileId)) {
        res.status(400).send('ID berkas tidak valid.');
        return;
      }

      const metaPath = path.resolve(CENTRAL_DRIVE_DIR, `${fileId}.meta.json`);
      if (metaPath.startsWith(CENTRAL_DRIVE_DIR + path.sep) && fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as {
          ext: string;
          mimeType: string;
          fileName: string;
        };
        if (!ALLOWED_MIME_TYPES[meta.mimeType]) {
          res.status(403).send('Tipe berkas tidak diizinkan.');
          return;
        }

        const binPath = path.resolve(CENTRAL_DRIVE_DIR, `${fileId}${meta.ext}`);
        if (binPath.startsWith(CENTRAL_DRIVE_DIR + path.sep) && fs.existsSync(binPath)) {
          res.setHeader('Content-Type', meta.mimeType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          res.setHeader(
            'Content-Disposition',
            `inline; filename="${meta.fileName.replace(/"/g, '')}"`
          );
          res.sendFile(binPath);
          return;
        }
      }

      // Fallback to Cloud Firestore central_file_blobs (files uploaded from Vercel or after restart)
      const cloudRecord = await fetchCentralFileBlobFromFirestore(firebaseCfg, fileId);
      if (!cloudRecord) {
        res.status(404).send('Berkas tidak ditemukan di Drive Pusat.');
        return;
      }

      res.setHeader('Content-Type', cloudRecord.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${cloudRecord.fileName.replace(/"/g, '')}"`
      );
      res.send(cloudRecord.buffer);
    } catch (err) {
      console.error('Error serving central file:', err);
      res.status(500).send('Gagal memuat berkas.');
    }
  });

  app.get('/api/central-drive/drive-thumb/:driveId', async (req, res) => {
    try {
      const driveId = req.params.driveId;
      if (!/^[a-zA-Z0-9_-]{10,120}$/.test(driveId)) {
        res.status(400).send('ID Google Drive tidak valid.');
        return;
      }

      const targetUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w800`;
      const upstream = await fetch(targetUrl, { redirect: 'follow' });
      if (!upstream.ok) {
        res.status(404).send('Thumbnail Google Drive tidak ditemukan.');
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
        res.status(403).send('Tipe media thumbnail tidak diizinkan.');
        return;
      }

      const arrBuf = await upstream.arrayBuffer();
      const buf = Buffer.from(arrBuf);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch (err) {
      console.error('Error proxying drive thumbnail:', err);
      res.status(500).send('Gagal memuat foto dari Google Drive.');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SIK Konfercab XII server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
