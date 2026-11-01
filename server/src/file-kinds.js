// Supported upload types, looked up by extension; the MIME type is only a fallback.
const FILE_KINDS = {
  '.pdf': { kind: 'pdf', mimeType: 'application/pdf' },
  '.docx': {
    kind: 'docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.xlsx': {
    kind: 'sheet',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  '.csv': { kind: 'sheet', mimeType: 'text/csv' },
  '.png': { kind: 'image', mimeType: 'image/png' },
  '.jpg': { kind: 'image', mimeType: 'image/jpeg' },
  '.jpeg': { kind: 'image', mimeType: 'image/jpeg' },
  '.webp': { kind: 'image', mimeType: 'image/webp' },
};

const EXT_BY_MIME = {
  'application/pdf': '.pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'text/csv': '.csv',
  'application/csv': '.csv',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

// The extension wins when the filename has a known one. The browser-reported MIME type
// is only consulted when the extension is missing or unknown.
export function detectFileKind(filename, mimeType) {
  const dot = filename.lastIndexOf('.');
  let ext = dot >= 0 ? filename.slice(dot).toLowerCase() : '';
  if (!FILE_KINDS[ext]) ext = EXT_BY_MIME[(mimeType ?? '').split(';')[0].trim().toLowerCase()] ?? ext;
  const entry = FILE_KINDS[ext];
  return entry ? { ...entry, ext } : null;
}
