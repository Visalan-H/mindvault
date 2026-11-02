import { useRef, useState } from 'react';
import { api } from '../api.js';

export default function CaptureBar({ onCaptured, onOpen }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [duplicateId, setDuplicateId] = useState(null);
  const fileInput = useRef(null);

  async function submit(action, onSuccess) {
    setBusy(true);
    setError('');
    setDuplicateId(null);
    try {
      const result = await action();
      if (result.duplicate) setDuplicateId(result.id);
      onSuccess?.();
      onCaptured();
    } catch (err) {
      setError(err.message);
      return err.message;
    } finally {
      setBusy(false);
    }
  }

  // Each upload clears the error, so collect them to show every failed file at the end.
  const uploadFiles = async (files) => {
    const errors = [];
    for (const file of files) {
      const failed = await submit(() => api.captureFile(file));
      if (failed) errors.push(files.length > 1 ? `${file.name}: ${failed}` : failed);
    }
    setError(errors.join(' '));
  };

  return (
    <section className="capture">
      <div
        className={`dropzone${dragging ? ' dragging' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => fileInput.current.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.current.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          uploadFiles([...e.dataTransfer.files]);
        }}
      >
        Drop files here or click to choose
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          data-testid="file-input"
          onChange={(e) => {
            uploadFiles([...e.target.files]);
            e.target.value = '';
          }}
        />
      </div>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) submit(() => api.captureUrl(url.trim()), () => setUrl(''));
        }}
      >
        <input
          type="url"
          placeholder="Paste a URL"
          aria-label="URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button disabled={busy || !url.trim()}>Add URL</button>
      </form>

      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (note.trim()) submit(() => api.captureNote(note), () => setNote(''));
        }}
      >
        <textarea
          rows={3}
          placeholder="Write a note"
          aria-label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button disabled={busy || !note.trim()}>Save note</button>
      </form>

      {duplicateId != null && (
        <p className="notice">
          Already in your vault.{' '}
          <button className="link" onClick={() => onOpen(duplicateId)}>
            Open existing item
          </button>
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
