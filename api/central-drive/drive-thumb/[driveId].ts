import { VercelReq, VercelRes } from '../../_lib/centralDriveServer';

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method && req.method !== 'GET') {
    res.status(405).send('Metode tidak diizinkan.');
    return;
  }

  const rawId = req.query.driveId;
  const driveId = Array.isArray(rawId) ? rawId[0] : rawId || '';
  if (!/^[a-zA-Z0-9_-]{10,120}$/.test(driveId)) {
    res.status(400).send('ID Google Drive tidak valid.');
    return;
  }

  try {
    const targetUrl = `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w800`;
    const upstream = await fetch(targetUrl, { redirect: 'follow' });
    if (!upstream.ok) {
      res.status(404).send('Thumbnail Google Drive tidak ditemukan.');
      return;
    }

    const contentType = (upstream.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      res.status(403).send('Tipe media thumbnail tidak diizinkan.');
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buf);
  } catch (err) {
    console.error('Vercel drive thumbnail proxy error:', err);
    res.status(500).send('Gagal memuat foto dari Google Drive.');
  }
}
