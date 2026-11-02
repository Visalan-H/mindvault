import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const FINAL = ['done', 'failed'];

export function StatusBadge({ status }) {
  return <span className={`badge badge-${status}`}>{status}</span>;
}

// Polls items that are still processing and reports back once they settle.
function usePendingStatuses(items, onSettled) {
  const [live, setLive] = useState({});
  const settled = useRef(onSettled);
  settled.current = onSettled;
  // A reloaded list carries fresh statuses, such as queued after a retry; older poll results no longer apply.
  useEffect(() => setLive({}), [items]);
  const pendingKey = items
    .filter((i) => i.status && !FINAL.includes(live[i.id] ?? i.status))
    .map((i) => i.id)
    .join(',');

  useEffect(() => {
    if (!pendingKey) return undefined;
    const ids = pendingKey.split(',');
    const timer = setInterval(async () => {
      let changed = false;
      for (const id of ids) {
        try {
          const { status } = await api.getItem(id);
          setLive((prev) => (prev[id] === status ? prev : { ...prev, [id]: status }));
          if (FINAL.includes(status)) changed = true;
        } catch {
          // item may have been deleted; the next refresh drops it
        }
      }
      if (changed) settled.current();
    }, 2000);
    return () => clearInterval(timer);
  }, [pendingKey]);

  return live;
}

export default function ItemList({ title, items, showSnippet, empty, onOpen, onSettled }) {
  const live = usePendingStatuses(items, onSettled);

  return (
    <section className="list">
      <h2>{title}</h2>
      {items.length === 0 && <p className="muted">{empty}</p>}
      <ul>
        {items.map((item) => {
          const status = live[item.id] ?? item.status;
          return (
            <li key={item.id}>
              <button className="card" onClick={() => onOpen(item.id)}>
                <div className="card-head">
                  <span className="title">{item.title || `Untitled ${item.kind}`}</span>
                  {status && <StatusBadge status={status} />}
                </div>
                <div className="meta">
                  <span className="kind">{item.kind}</span>
                  {item.tags?.map((t) => (
                    <span className="tag" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
                {showSnippet && item.snippet && <p className="snippet">{item.snippet}</p>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
