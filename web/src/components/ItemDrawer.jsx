import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { StatusBadge } from './ItemList.jsx';

const FINAL = ['done', 'failed'];

export default function ItemDrawer({ id, onClose, onOpen, onChanged }) {
  const [item, setItem] = useState(null);
  const [related, setRelated] = useState([]);
  const [error, setError] = useState('');
  const [showText, setShowText] = useState(false);

  // A load for the previous item can finish after the drawer moved on; its results are dropped.
  const shownId = useRef(id);
  shownId.current = id;

  const load = useCallback(async () => {
    try {
      const [data, rel] = await Promise.all([api.getItem(id), api.related(id)]);
      if (shownId.current !== id) return;
      setItem(data);
      setRelated(rel);
      setError('');
    } catch (err) {
      if (shownId.current === id) setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    setItem(null);
    setRelated([]);
    setShowText(false);
    load();
  }, [load]);

  useEffect(() => {
    if (!item || FINAL.includes(item.status)) return undefined;
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [item, load]);

  async function retry() {
    try {
      await api.retry(id);
      await load();
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove() {
    if (!window.confirm('Delete this item permanently?')) return;
    try {
      await api.remove(id);
      onClose();
      onChanged();
    } catch (err) {
      setError(err.message);
    }
  }

  const isUrl = item?.kind === 'url';
  const hasOriginal = item && item.kind !== 'note';

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-label="Item details" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">
          &times;
        </button>
        {error && <p className="error">{error}</p>}
        {!item && !error && <p className="muted">Loading...</p>}
        {item && (
          <>
            <h2>{item.title || item.original_name || `Untitled ${item.kind}`}</h2>
            <div className="meta">
              <StatusBadge status={item.status} />
              <span className="kind">{item.kind}</span>
              <span className="muted">{new Date(item.created_at).toLocaleString()}</span>
            </div>

            <div className="actions">
              {item.status === 'failed' && <button onClick={retry}>Retry</button>}
              {isUrl && item.url && (
                <a className="button" href={item.url} target="_blank" rel="noreferrer">
                  Open URL
                </a>
              )}
              {hasOriginal && !isUrl && (
                <a className="button" href={api.originalUrl(item.id)} target="_blank" rel="noreferrer">
                  Open original
                </a>
              )}
              <button className="danger" onClick={remove}>
                Delete
              </button>
            </div>

            {item.summary && (
              <section>
                <h3>Summary</h3>
                <p>{item.summary}</p>
              </section>
            )}
            {item.tags?.length > 0 && (
              <section>
                <h3>Tags</h3>
                <div className="meta">
                  {item.tags.map((t) => (
                    <span className="tag" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </section>
            )}
            {item.topics?.length > 0 && (
              <section>
                <h3>Topics</h3>
                <div className="meta">
                  {item.topics.map((t) => (
                    <span className="tag topic" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </section>
            )}

            {item.extracted_text && (
              <section>
                <h3>
                  <button className="link" onClick={() => setShowText(!showText)} aria-expanded={showText}>
                    {showText ? 'Hide' : 'Show'} extracted text
                  </button>
                </h3>
                {showText && <pre className="extracted">{item.extracted_text}</pre>}
              </section>
            )}

            <section>
              <h3>Attempts</h3>
              {item.attempts.length === 0 && <p className="muted">No attempts yet.</p>}
              <ol className="attempts">
                {item.attempts.map((a) => (
                  <li key={a.id}>
                    <StatusBadge status={a.status} /> attempt {a.attempt_number}
                    {a.error && <div className="error">{a.error}</div>}
                  </li>
                ))}
              </ol>
            </section>

            <section>
              <h3>Related</h3>
              {related.length === 0 && <p className="muted">No related items.</p>}
              <ul className="related">
                {related.map((r) => (
                  <li key={r.id}>
                    <button className="link" onClick={() => onOpen(r.id)}>
                      {r.title || `Untitled ${r.kind}`}
                    </button>
                    {r.summary && <p className="muted">{r.summary}</p>}
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </aside>
    </div>
  );
}
