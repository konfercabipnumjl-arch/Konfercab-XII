import { VercelReq, VercelRes } from './_lib/centralDriveServer';

export default function handler(_req: VercelReq, res: VercelRes): void {
  res.status(200).json({ ok: true, service: 'sik-konfercab-central-drive', runtime: 'vercel' });
}
