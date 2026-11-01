import { extractDocx } from './docx.js';
import { extractImage } from './image.js';
import { extractNote } from './note.js';
import { extractPdf } from './pdf.js';
import { extractSheet } from './sheet.js';
import { extractUrl } from './url.js';

// Each extractor takes { source, snapshot, storageDir, llm } and returns { text }.
const extractors = {
  docx: extractDocx,
  image: extractImage,
  note: extractNote,
  pdf: extractPdf,
  sheet: extractSheet,
  url: extractUrl,
};

export async function extractText(context) {
  const extractor = extractors[context.source.kind];
  if (!extractor) throw new Error(`No extractor for kind "${context.source.kind}"`);
  return extractor(context);
}
