import { extractNote } from './note.js';
import { extractPdf } from './pdf.js';
import { extractUrl } from './url.js';

// Each extractor takes { source, snapshot, storageDir, llm } and returns { text }.
// Later kinds (pdf, url, docx, sheet, image) register here.
const extractors = {
  note: extractNote,
  pdf: extractPdf,
  url: extractUrl,
};

export async function extractText(context) {
  const extractor = extractors[context.source.kind];
  if (!extractor) throw new Error(`No extractor for kind "${context.source.kind}"`);
  return extractor(context);
}
