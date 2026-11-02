<img src="assets/icon.svg" width="64" height="64" alt="">

# mindvault

MindVault is a local, single-user knowledge vault. You capture files, web pages and notes; in the background it extracts the text, splits it into chunks, embeds the chunks and generates metadata (title, summary, tags, topics). Search is hybrid: BM25 lexical ranking and dense vector similarity, merged with reciprocal rank fusion (RRF). An evaluation script scores retrieval quality against queries you write yourself.

This guide targets Windows 11. Commands are PowerShell; the npm scripts are cross-platform.

## Prerequisites

- **Node.js 22 or newer** (`node --version`).
- **Docker Desktop with the WSL2 backend.** Windows 11 Home requires WSL2: run `wsl --install` in an administrator PowerShell, reboot, then in Docker Desktop open Settings, General, and enable "Use the WSL 2 based engine".
- **Ollama for Windows** (ollama.com). It serves the embedding model on port 11434.
- **A free Groq API key** from console.groq.com. Used for metadata and image reading.

## Setup

1. Clone the repository and open PowerShell in it.

2. Start the database. This runs ParadeDB (Postgres 18 with `pg_search` and `pgvector`) on port 5432, with data in a named Docker volume:

   ```powershell
   docker compose up -d
   ```

3. Pull the embedding model (768 dimensions):

   ```powershell
   ollama pull nomic-embed-text
   ```

4. Create your environment file and fill in the Groq key:

   ```powershell
   copy .env.example .env
   notepad .env
   ```

   | Variable | Meaning |
   | --- | --- |
   | `DATABASE_URL` | Postgres connection string. The default matches `docker-compose.yml`. |
   | `GROQ_API_KEY` | Your Groq key. Required. |
   | `OLLAMA_URL` | Where Ollama listens. Default `http://localhost:11434`. |
   | `STORAGE_DIR` | Where uploaded files are kept, relative to the repo root. Default `./storage`. |
   | `PORT` | Server port. Default `3001`. |
   | `IMAGE_READER` | Optional. Set to `tesseract` to read images locally with OCR instead of calling Groq's vision model. Leave unset otherwise. |

5. Install dependencies and create the tables:

   ```powershell
   npm install
   npm run migrate
   ```

6. Check that Ollama and Groq both work:

   ```powershell
   npm run smoke
   ```

   Success looks like:

   ```
   Ollama OK: 768-dimension vector, first values ...
   Groq OK: { "title": ..., "summary": ..., "tags": [...], "topics": [...] }
   ```

   A line starting `Ollama FAILED` or `Groq FAILED` names the problem; see Troubleshooting.

7. Run it.

   - Development: `npm run dev`, then open http://localhost:5173. It starts the database container, waits for it to accept connections, applies any new migrations, then starts the server and Vite. Vite serves the page and proxies `/api` to the server on `PORT` (3001). The container has `restart: unless-stopped`, so it also comes back on its own after a reboot once Docker is running.
   - Single process: `npm run build`, then `npm start --workspace server`, and open http://localhost:3001.

   The server accepts connections from this machine only. The API has no login, so it is not exposed to the network.

## Using it

- Drop files onto the drop zone (or click it): pdf, docx, xlsx, csv, png, jpg, webp. Files are limited to 50 MB.
- Paste a URL, or write a note, and submit. A URL must serve an HTML page of at most 20 MB. For a link to a PDF or other file, download it and drop the file instead.
- Each item shows a status badge while it is processed in the background. A failed item can be retried.
- Click an item to open its drawer: summary, tags, topics, text, related items, and the Retry and Delete buttons. Delete is permanent.
- Search from the box at the top. Add `?debug=1` to the address (http://localhost:5173/?debug=1) to show a switch between hybrid, bm25 and dense modes.

## Evaluation

1. Load the items you want to evaluate against and wait until they are done.
2. List their ids: `npm run export-ids` (prints id, kind and title, tab-separated).
3. Write `eval/queries.json` in the format of `eval/queries.example.json`: a list of `{ "id", "query", "relevant": [item ids] }`. Write it before you run any search, so the queries are not shaped by what you saw.
4. Run:

   ```powershell
   npm run eval -- eval/queries.json
   ```

The results are printed and written to `eval/results-<timestamp>.md`, together with the sha256 of the queries file. Both `eval` and `export-ids` talk to `http://localhost:3001`; set `MINDVAULT_URL` to point elsewhere (`$env:MINDVAULT_URL = "http://localhost:3002"`). The server must be running.

## Tests

```powershell
npm test
```

`npm test` starts the database container first if it is not running. Each test file creates and drops its own temporary database, and uses a fake embedder and LLM, so Ollama and Groq are not needed.

## Troubleshooting

- **Port 5432 is already in use.** A local Postgres is running. Stop its service, or change the left side of `"5432:5432"` in `docker-compose.yml` (for example `"5433:5432"`) and update `DATABASE_URL` to match.
- **Docker will not start / `docker compose` fails.** Make sure Docker Desktop is running and using the WSL2 engine (`wsl --status`).
- **"Ollama is not reachable".** Start Ollama (it normally runs in the tray), check `OLLAMA_URL`, and confirm the model is pulled with `ollama list`.
- **Groq "rate limited (HTTP 429)".** Retried automatically: an item gets 3 processing attempts with increasing backoff. If it still ends up failed, press Retry in the drawer after a minute.
- **An image fails with "HTTP 413" from Groq.** Groq refused the image as too large. Use a smaller image, or set `IMAGE_READER=tesseract`.
- **"GROQ_API_KEY is not set".** `.env` must be in the repository root, with no quotes around the key. Restart the server after editing it.
- **Reset everything.** Stop the server, then:

  ```powershell
  docker compose down -v
  Remove-Item -Recurse -Force storage
  ```

  Then `npm run dev` recreates the database and tables.

## If Docker takes too long: Neon fallback

If getting Docker working takes more than 30 minutes, you can use Neon's free Postgres with pgvector instead. Neon deprecated `pg_search` for new projects in March 2026, so BM25 is not available there. The first migration runs `CREATE EXTENSION pg_search` and creates a `bm25` index, and both would fail. Lexical search would need to use Postgres `ts_rank` instead.

This codebase does not implement that. It is a code change you would have to make yourself (migration and the lexical half of search). The paper would then say "lexical" instead of "BM25".

## Not yet verified

- `docker compose` on Windows with WSL2, and drag-and-drop in a Windows browser. Both were verified on Linux only.
- Search quality with real embeddings. All three modes return sensible results on a handful of items; the evaluation measures which is best.

## Project layout

```
docker-compose.yml     ParadeDB database
.env.example           settings template
server/
  migrations/          SQL schema
  src/                 Express API, capture, extractors, worker, search
  src/adapters/        Ollama embedder, Groq LLM, tesseract image reader
  scripts/smoke.js     Ollama and Groq check
  test/                API tests with fakes
web/                   Vite + React single-page UI
eval/                  export-ids, run-eval, queries.example.json
```
