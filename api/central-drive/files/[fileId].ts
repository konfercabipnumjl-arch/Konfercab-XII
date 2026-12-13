import {
  ALLOWED_MIME_TYPES,
  VercelReq,
  VercelRes,
  fetchCentralFileBlobFromFirestore,
  isValidSafeId,
  loadFirebaseConfig,
} from '../../_lib/centralDriveServer';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).send('Metode tidak diizinkan.');
    return;
  }

  const rawId = req.query.fileId;
  const fileId = Array.isArray(rawId) ? rawId[0] : rawId || '';
  if (!isValidSafeId(fileId)) {
    res.status(400).send('ID berkas tidak valid.');
    return;
  }

  try {
    const cfg = loadFirebaseConfig();
    const record = await fetchCentralFileBlobFromFirestore(cfg, fileId);
    if (!record || !ALLOWED_MIME_TYPES[record.mimeType]) {
      res.status(404).send('Berkas tidak ditemukan di Drive Pusat.');
      return;
    }

    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${record.fileName.replace(/"/g, '')}"`
    );
    res.status(200).send(record.buffer);
  } catch (err) {
    console.error('Vercel central-drive file fetch error:', err);
    res.status(500).send('Gagal memuat berkas dari Drive Pusat.');
  }
}
