import crypto from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';

import { getDataFilePath, store } from '../store.js';

import { readBody, sendJson } from './utils.js';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

export const getAttachmentsRootDir = (): string => {
  return path.join(path.dirname(getDataFilePath()), '.ideas-board-attachments');
};

const sanitizeBaseName = (filename: string): string => {
  const base = path.basename(filename, path.extname(filename));
  const cleaned = base.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return (cleaned || 'screenshot').slice(0, 48);
};

const parseDataUrl = (
  dataUrl: string,
): { mimeType: string; buffer: Buffer } | null => {
  const match = dataUrl.match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;
  const mimeType = match[1].trim().toLowerCase();
  const base64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64, 'base64');
  return { mimeType, buffer };
};

export const handleAttachmentRoutes = async (
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
): Promise<boolean> => {
  const uploadMatch = pathname.match(/^\/api\/cards\/([^/]+)\/attachments$/);
  if (uploadMatch && req.method === 'POST') {
    const cardId = uploadMatch[1];
    const card = store.getCard(cardId);
    if (!card) {
      sendJson(res, 404, { error: 'Card not found' });
      return true;
    }

    const body = await readBody(req);
    const dataUrl = typeof body.dataUrl === 'string' ? body.dataUrl : '';
    const rawFilename =
      typeof body.filename === 'string' ? body.filename : 'screenshot.png';

    const parsed = parseDataUrl(dataUrl);
    if (!parsed) {
      sendJson(res, 400, { error: 'Valid base64 image dataUrl is required' });
      return true;
    }

    const ext = ALLOWED_IMAGE_MIME_TO_EXT[parsed.mimeType];
    if (!ext) {
      sendJson(res, 400, {
        error: 'Unsupported image type. Allowed: PNG, JPEG, WebP, GIF.',
      });
      return true;
    }

    if (
      parsed.buffer.length === 0 ||
      parsed.buffer.length > MAX_ATTACHMENT_BYTES
    ) {
      sendJson(res, 400, {
        error: 'Image size must be between 1 byte and 10 MB.',
      });
      return true;
    }

    const safeCardId = path.basename(cardId);
    const safeName = sanitizeBaseName(rawFilename);
    const uniqueSuffix = crypto.randomBytes(4).toString('hex');
    const storedFilename = `${Date.now()}-${uniqueSuffix}-${safeName}${ext}`;

    const cardDir = path.join(getAttachmentsRootDir(), safeCardId);
    fs.mkdirSync(cardDir, { recursive: true });
    fs.writeFileSync(path.join(cardDir, storedFilename), parsed.buffer);

    const url = `/api/attachments/${encodeURIComponent(safeCardId)}/${encodeURIComponent(storedFilename)}`;
    const alt = safeName.replace(/-/g, ' ');
    sendJson(res, 201, {
      ok: true,
      url,
      filename: storedFilename,
      markdown: `![${alt}](${url})`,
    });
    return true;
  }

  const serveMatch = pathname.match(/^\/api\/attachments\/([^/]+)\/([^/]+)$/);
  if (serveMatch && req.method === 'GET') {
    const safeCardId = path.basename(decodeURIComponent(serveMatch[1]));
    const safeFilename = path.basename(decodeURIComponent(serveMatch[2]));
    const rootDir = path.resolve(getAttachmentsRootDir());
    const filePath = path.resolve(rootDir, safeCardId, safeFilename);

    if (!filePath.startsWith(rootDir + path.sep) || !fs.existsSync(filePath)) {
      sendJson(res, 404, { error: 'Attachment not found' });
      return true;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = EXT_TO_MIME[ext];
    if (!contentType) {
      sendJson(res, 404, { error: 'Attachment not found' });
      return true;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
    return true;
  }

  return false;
};
