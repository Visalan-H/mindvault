// Fallback for describeImage when the Groq image model reads screenshots badly. tesseract.js is
// imported lazily so it is only loaded when IMAGE_READER=tesseract.
export function createTesseractImageReader({ importTesseract = () => import('tesseract.js') } = {}) {
  return {
    async describeImage(bytes) {
      const { recognize } = await importTesseract();
      const { data } = await recognize(Buffer.from(bytes), 'eng');
      const text = (data.text ?? '').trim();
      return { text, description: text ? 'Image with text read by OCR.' : 'Image with no readable text.' };
    },
  };
}
