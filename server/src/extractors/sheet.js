import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';
import { resolveStored } from '../storage.js';

// One line per row: "Header: value | Header: value". Empty cells are skipped and the
// first row is the header. When a workbook has several sheets each line is prefixed "[Sheet] ".
export async function extractSheet({ source, storageDir }) {
  const buffer = await readFile(resolveStored(storageDir, source.storage_path));
  const workbook = source.mime_type === 'text/csv' ? readCsv(buffer) : XLSX.read(buffer, { type: 'buffer' });
  const prefixed = workbook.SheetNames.length > 1;
  const lines = [];
  for (const name of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: false, defval: '' });
    if (rows.length === 0) continue;
    const headers = rows[0].map((h, i) => String(h).trim() || `Column ${i + 1}`);
    for (const row of rows.slice(1)) {
      const cells = [];
      row.forEach((value, i) => {
        const text = String(value).trim();
        if (text) cells.push(`${headers[i] ?? `Column ${i + 1}`}: ${text}`);
      });
      if (cells.length) lines.push((prefixed ? `[${name}] ` : '') + cells.join(' | '));
    }
  }
  return { text: lines.join('\n') };
}

// SheetJS reads CSV bytes without a BOM as latin-1, which garbles UTF-8. Decode UTF-8 first and
// keep the latin-1 reading for bytes that are not valid UTF-8, such as legacy Excel exports.
function readCsv(buffer) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return XLSX.read(buffer, { type: 'buffer' });
  }
  return XLSX.read(text, { type: 'string' });
}
