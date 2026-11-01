// Pure ranking metrics. `ranked` is an array of ids in rank order, `relevant` an array of ids.
const toSet = (relevant) => new Set(relevant.map(Number));

export function recallAtK(ranked, relevant, k) {
  const rel = toSet(relevant);
  if (rel.size === 0) return 0;
  const hits = new Set(ranked.slice(0, k).map(Number).filter((id) => rel.has(id)));
  return hits.size / rel.size;
}

// Reciprocal rank of the first relevant id; 0 when none appears in the list.
export function reciprocalRank(ranked, relevant) {
  const rel = toSet(relevant);
  const index = ranked.findIndex((id) => rel.has(Number(id)));
  return index === -1 ? 0 : 1 / (index + 1);
}

export const mean = (values) => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);
