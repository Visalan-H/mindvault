// pgvector accepts vectors as a '[1,2,3]' text literal.
export function toVectorLiteral(vector) {
  return `[${vector.join(',')}]`;
}

export function meanVector(vectors) {
  const mean = new Array(vectors[0].length).fill(0);
  for (const v of vectors) for (let i = 0; i < mean.length; i++) mean[i] += v[i];
  return mean.map((x) => x / vectors.length);
}
