# VocabDeck

VocabDeck is a small web app for vocabulary practice.

- **Teachers** log in, create a vocabulary set (type/paste/import file/import photo), and get a share code.
- **Pupils** open the code and practice with word list, flashcards, write mode, quiz, and match. No pupil login.
- Recent opened sets are saved in the browser (localStorage).

## Run locally

```bash
cd vocabdeck
python3 server.py
```

Then open: http://localhost:5173

Optional port:

```bash
PORT=5173 python3 server.py
```

The local server uses SQLite (`vocabdeck.db`, created automatically) and system Tesseract for photo reading.

## Run on the web (Cloudflare Workers)

The `worker/` folder is a Cloudflare Workers version of the same API, backed by a D1 (SQLite) database. It serves the same `static/` frontend, so the app behaves the same, and the free plan needs no credit card.

```bash
cd worker
npm install
npx wrangler login
npx wrangler d1 create vocabdeck
# copy the database_id into worker/wrangler.jsonc
npx wrangler d1 execute vocabdeck --remote --file=schema.sql
npx wrangler deploy
```

The site is then available at `https://vocabdeck.<your-subdomain>.workers.dev`.
On the hosted site, photo reading runs in the browser with Tesseract.js (the first photo downloads the reader).

## Open in VS Code

- Open the project folder in VS Code, or
- Open the workspace file `vocabdeck.code-workspace`

Main files:
- `server.py` — Python backend + SQLite + static file server (local)
- `worker/` — Cloudflare Workers backend + D1 schema (hosted)
- `static/index.html` — app shell
- `static/styles.css` — styles
- `static/app.js` — frontend logic (import, photo reading, practice modes)
- `vocabdeck.db` — local SQLite database (created automatically, never published)

## Photo import

**Read photo** works without any cloud service:

- Locally: the Python server uses system Tesseract.
- On the public site: the browser uses Tesseract.js (loaded once from a CDN, then cached).

For photos with no clear `-` / `=` separators, you can also use **Read with AI** when running locally with [Ollama](https://ollama.com):

1. Install Ollama
2. Pull a vision model:
   ```bash
   ollama pull llama3.2-vision
   ```
3. Make sure Ollama is running, then in VocabDeck click **Read with AI** and pick the photo.

Optional environment variables:
- `VOCABDECK_AI_MODEL` — model name (default: auto-detect local vision model, fallback `llama3.2-vision`)
- `VOCABDECK_OLLAMA_URL` — Ollama base URL (default `http://localhost:11434`)
- `VOCABDECK_AI_BASE_URL` / `VOCABDECK_AI_API_KEY` — OpenAI-compatible cloud endpoint/key
- `VOCABDECK_DB` — local database path (default `vocabdeck.db`)
- `PORT` / `HOST` — local server bind address (default `5173` / `0.0.0.0`)

## Notes

- Photo reading works best with a clear, straight printed list.
- After photo reading, always review the detected pairs before saving.
