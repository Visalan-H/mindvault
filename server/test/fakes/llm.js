// failTimes: number of calls (of either operation) that throw before calls succeed.
export function createFakeLlm({
  metadata = { title: 'Untitled', summary: 'A summary.', tags: ['tag'], topics: ['topic'] },
  imageText = 'Text read from the image',
  imageDescription = 'An image',
  failTimes = 0,
} = {}) {
  let remainingFailures = failTimes;
  const calls = { metadata: 0, image: 0 };

  function maybeFail() {
    if (remainingFailures > 0) {
      remainingFailures--;
      throw new Error('Fake LLM failure');
    }
  }

  return {
    calls,
    failNext(n) {
      remainingFailures = n;
    },
    async generateMetadata(text) {
      calls.metadata++;
      maybeFail();
      return typeof metadata === 'function' ? metadata(text) : { ...metadata };
    },
    async describeImage(bytes, mimeType) {
      calls.image++;
      maybeFail();
      return { text: imageText, description: imageDescription };
    },
  };
}
