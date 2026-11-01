// Supported upload types, looked up by extension. Later kinds (docx, sheet, image) add rows here.
const FILE_KINDS = {
  '.pdf': { kind: 'pdf', mimeType: 'application/pdf' },
};

export function detectFileKind(filename) {
  const dot = filename.lastIndexOf('.');
  const ext = dot >= 0 ? filename.slice(dot).toLowerCase() : '';
  const entry = FILE_KINDS[ext];
  return entry ? { ...entry, ext } : null;
}
