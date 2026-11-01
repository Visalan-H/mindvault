export async function extractNote({ source }) {
  return { text: source.note_text };
}
