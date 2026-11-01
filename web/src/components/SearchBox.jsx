import { useEffect, useState } from 'react';

export default function SearchBox({ query, onQuery, mode, onMode, debug }) {
  const [text, setText] = useState(query);

  useEffect(() => {
    const t = setTimeout(() => onQuery(text), 300);
    return () => clearTimeout(t);
  }, [text, onQuery]);

  return (
    <div className="search">
      <input
        type="search"
        placeholder="Search your vault"
        aria-label="Search"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {debug && (
        <select value={mode} onChange={(e) => onMode(e.target.value)} aria-label="Search mode">
          <option value="hybrid">hybrid</option>
          <option value="bm25">bm25</option>
          <option value="dense">dense</option>
        </select>
      )}
    </div>
  );
}
