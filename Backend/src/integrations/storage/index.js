const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { config } = require('../../config/env');
const { errors } = require('../../core/http/errors');

/**
 * File storage adapter. `local` writes to UPLOAD_DIR with random names and serves files
 * under /uploads. Client-supplied names and paths are never used on disk. Swap in an
 * S3/R2 adapter by implementing `save(buffer, { extension, folder })` → { url, key }.
 */
const IMAGE_SIGNATURES = [
  { extension: 'png', mime: 'image/png', test: (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { extension: 'jpg', mime: 'image/jpeg', test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { extension: 'webp', mime: 'image/webp', test: (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  { extension: 'gif', mime: 'image/gif', test: (b) => b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)) }
];

function detectImage(buffer) {
  return IMAGE_SIGNATURES.find((signature) => signature.test(buffer)) || null;
}

const localAdapter = {
  async save(buffer, { extension, folder }) {
    const safeFolder = folder.replace(/[^a-z0-9-]/gi, '');
    const name = `${Date.now().toString(36)}-${crypto.randomBytes(12).toString('hex')}.${extension}`;
    const directory = path.join(config.uploads.dir, safeFolder);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, name), buffer, { flag: 'wx' });
    const relative = `/uploads/${safeFolder}/${name}`;
    return { key: `${safeFolder}/${name}`, url: `${config.uploads.publicBaseUrl}${relative}` };
  }
};

const adapter = localAdapter;

async function saveImage(buffer, folder) {
  const type = detectImage(buffer);
  if (!type) throw errors.badRequest('Only PNG, JPEG, WebP or GIF images are allowed.');
  return { ...(await adapter.save(buffer, { extension: type.extension, folder })), mime: type.mime, size: buffer.length };
}

const memoryUpload = (maxBytes) => multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 10 } });

const imageUpload = memoryUpload(config.uploads.maxBytes).single('file');
const csvUpload = memoryUpload(2 * 1024 * 1024).single('file');

/** Accepts only UTF-8 text without NUL bytes; returns the decoded text. */
function readCsvBuffer(file) {
  if (!file) throw errors.badRequest('Attach a CSV file in the "file" field.');
  if (!/\.csv$/i.test(file.originalname || '')) throw errors.badRequest('Only .csv files are supported.');
  if (file.buffer.includes(0)) throw errors.badRequest('The file does not look like a CSV text file.');
  return file.buffer.toString('utf8');
}

module.exports = { saveImage, detectImage, imageUpload, csvUpload, readCsvBuffer };
