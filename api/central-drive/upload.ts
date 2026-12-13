import crypto from 'node:crypto';
import {
  ALLOWED_MIME_TYPES,
  CATEGORY_SUBFOLDERS,
  VercelReq,
  VercelRes,
  extractHeaderString,
  fetchConfiguredAppsScriptUrl,
  loadFirebaseConfig,
  sanitizeFileName,
  uploadToCentralAppsScript,
  uploadToGoogleDriveViaServiceAccount,
  verifyFirebaseIdToken,
} from '../_lib/centralDriveServer';

const MAX_VERCEL_UPLOAD_BYTES = 3 * 1024 * 1024;

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Metode harus POST.' });
    return;
  }

  try {
    const firebaseCfg = loadFirebaseConfig();
    const authHeader = extractHeaderString(req.headers.authorization);
    const verifiedUser = await verifyFirebaseIdToken(authHeader, firebaseCfg.apiKey);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error: 'Sesi pengguna belum terautentikasi atau email belum terverifikasi.',
      });
      return;
    }

    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {}) as {
      fileId?: string;
      fileName?: string;
      mimeType?: string;
      dataBase64?: string;
      category?: string;
      organizationName?: string;
    };

    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    const ext = ALLOWED_MIME_TYPES[mimeType];
    if (!ext) {
      res.status(400).json({ error: 'Format berkas harus JPG, PNG, WEBP, atau PDF.' });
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
    if (fileBuffer.length === 0 || fileBuffer.length > MAX_VERCEL_UPLOAD_BYTES) {
      res.status(400).json({
        error: 'Ukuran berkas melebihi batas pengiriman langsung API (maks 3 MB).',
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
        : `cf_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;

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
        res.status(200).json({
          fileId,
          url: saUploaded.url,
          driveFileId: saUploaded.id,
          driveUrl: saUploaded.webViewLink,
          driveSynced: true,
          storageProvider: 'google_drive_service_account',
          fileName: safeOriginal,
          mimeType,
          sizeBytes: fileBuffer.length,
        });
        return;
      }
    }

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
        res.status(200).json({
          fileId,
          url: scriptUploaded.url,
          driveFileId: scriptUploaded.id,
          driveUrl: scriptUploaded.webViewLink,
          driveSynced: true,
          storageProvider: 'google_drive_script',
          fileName: safeOriginal,
          mimeType,
          sizeBytes: fileBuffer.length,
        });
        return;
      }
    }

    res.status(200).json({
      fileId,
      url: `/api/central-drive/files/${fileId}`,
      driveFileId: '',
      driveUrl: '',
      driveSynced: false,
      storageProvider: 'firestore_cloud',
      fileName: safeOriginal,
      mimeType,
      sizeBytes: fileBuffer.length,
    });
  } catch (err) {
    console.error('Vercel upload central drive error:', err);
    res.status(500).json({
      error: 'Terjadi kesalahan saat meneruskan berkas ke Drive Pusat.',
    });
  }
}
