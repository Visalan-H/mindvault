const baseUrl = (process.env.MINDVAULT_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

try {
  const res = await fetch(`${baseUrl}/api/items?limit=1000`);
  if (!res.ok) throw new Error(`Listing items failed (${res.status})`);
  const items = await res.json();
  items.sort((a, b) => Number(a.id) - Number(b.id));
  for (const item of items) console.log(`${item.id}\t${item.kind}\t${item.title ?? '(untitled)'}`);
} catch (err) {
  console.error(err.cause?.code === 'ECONNREFUSED' ? `Cannot reach the server at ${baseUrl}. Is it running?` : err.message);
  process.exit(1);
}
