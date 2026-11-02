// tesseract.js is CommonJS, so under ESM its functions live on the default export only.
export const importTesseract = async () => (await import('tesseract.js')).default;

// Fallback for describeImage when the Groq image model reads screenshots badly. tesseract.js is
// imported lazily so it is only loaded when IMAGE_READER=tesseract.
export function createTesseractImageReader({ importTesseract: load = importTesseract } = {}) {
  return {
    async describeImage(bytes) {
      const { recognize } = await load();
      const { data } = await recognize(Buffer.from(bytes), 'eng');
      const text = (data.text ?? '').trim();
      return { text, description: text ? 'Image with text read by OCR.' : 'Image with no readable text.' };
    },
  };
}
