// Photos, voice and documents that go out to customers: what is allowed, where
// it is kept, and reading it back for a channel to send. No video: it costs too
// much to store and send.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import config from './config.js';
import { imageType, CatalogError } from './sheetParse.js';

export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
export const MEDIA_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp|ogg|mp3|m4a|pdf)$/;
const MAX_FILES = 500;

const TYPES = {
  jpg: ['image', 'image/jpeg'],
  png: ['image', 'image/png'],
  webp: ['image', 'image/webp'],
  ogg: ['audio', 'audio/ogg'],
  mp3: ['audio', 'audio/mpeg'],
  m4a: ['audio', 'audio/mp4'],
  pdf: ['document', 'application/pdf']
};

const mediaDir = () => path.join(config.dataDir, 'media');
// Product photos live in their own folder but are sent the same way.
const productDir = () => path.join(config.dataDir, 'product-images');

// Decided from the first bytes, never from the name or the browser's say-so.
export function sniffExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  const image = imageType(buffer);
  if (image) return image === 'image/png' ? 'png' : image === 'image/webp' ? 'webp' : 'jpg';
  const at = (from, to) => buffer.toString('latin1', from, to);
  if (at(0, 4) === 'OggS') return 'ogg';
  if (at(0, 4) === '%PDF') return 'pdf';
  if (at(0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe6) === 0xe2)) return 'mp3';
  // The same container holds video; only a sound-only one is taken.
  if (at(4, 8) === 'ftyp' && (at(8, 11) === 'M4A' || (buffer.includes('soun') && !buffer.includes('vide')))) return 'm4a';
  return null;
}

export const mediaKind = (name) => TYPES[name.split('.').pop()]?.[0] || null;

export function saveMedia(buffer) {
  const ext = sniffExtension(buffer);
  if (!ext) throw new CatalogError('Use a JPG, PNG or WebP photo, or an MP3, M4A or OGG voice file.');
  if (buffer.length > MAX_MEDIA_BYTES) throw new CatalogError('The file must be 4 MB or smaller.', 413);
  fs.mkdirSync(mediaDir(), { recursive: true });
  if (fs.readdirSync(mediaDir()).length >= MAX_FILES) throw new CatalogError('Too many saved files.');
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(mediaDir(), name), buffer);
  return { file: name, kind: TYPES[ext][0], mimetype: TYPES[ext][1] };
}

export function mediaPath(name) {
  if (!MEDIA_NAME_RE.test(String(name || ''))) return null;
  return [mediaDir(), productDir()].map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) || null;
}

// What a channel needs to send it, or null if the file is gone.
export function loadAttachment(name, { caption = '', filename = '' } = {}) {
  const file = mediaPath(name);
  if (!file) return null;
  const [kind, mimetype] = TYPES[name.split('.').pop()];
  return { file: name, kind, mimetype, base64: fs.readFileSync(file).toString('base64'), filename: filename || name, caption };
}

export function removeMedia(name) {
  if (MEDIA_NAME_RE.test(String(name || ''))) fs.rmSync(path.join(mediaDir(), name), { force: true });
}
