import { useCallback, useEffect, useRef, useState } from 'react';
import CaptureBar from './components/CaptureBar.jsx';
import SearchBox from './components/SearchBox.jsx';
import ItemList from './components/ItemList.jsx';
import ItemDrawer from './components/ItemDrawer.jsx';
import { api } from './api.js';

const debug = new URLSearchParams(location.search).get('debug') === '1';

export default function App() {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('hybrid');
  const [openId, setOpenId] = useState(null);
  const [recent, setRecent] = useState([]);
  const [results, setResults] = useState([]);
  const [error, setError] = useState('');

  const loadRecent = useCallback(async () => {
    try {
      setRecent(await api.listItems());
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  const q = query.trim();
  // Responses can arrive out of order; only the newest request may set results.
  const latestSearch = useRef(0);
  const runSearch = useCallback(async () => {
    if (!q) return;
    const request = ++latestSearch.current;
    try {
      const found = await api.search(q, debug ? mode : undefined);
      if (request !== latestSearch.current) return;
      setResults(found);
      setError('');
    } catch (err) {
      if (request === latestSearch.current) setError(err.message);
    }
  }, [q, mode]);

  useEffect(() => {
    if (q) runSearch();
  }, [q, runSearch]);

  const refresh = () => {
    loadRecent();
    if (q) runSearch();
  };

  return (
    <div className="app">
      <header>
        <h1>MindVault</h1>
      </header>
      <CaptureBar onCaptured={loadRecent} onOpen={setOpenId} />
      <SearchBox query={query} onQuery={setQuery} mode={mode} onMode={setMode} debug={debug} />
      {error && <p className="error">{error}</p>}
      <ItemList
        title={q ? `Results for "${q}"` : 'Recent items'}
        items={q ? results : recent}
        showSnippet={Boolean(q)}
        empty={q ? 'No matches.' : 'Nothing captured yet. Drop a file, paste a URL or write a note.'}
        onOpen={setOpenId}
        onSettled={refresh}
      />
      {openId != null && (
        <ItemDrawer
          id={openId}
          onClose={() => setOpenId(null)}
          onOpen={setOpenId}
          onChanged={refresh}
        />
      )}
    </div>
  );
}
