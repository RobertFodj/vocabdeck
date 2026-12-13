# VocabDeck

> **Demo mode:** VocabDeck is a demo and may have flaws. Some features may not work perfectly, and data may be lost/changed.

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

## Open in VS Code

- Open the project folder in VS Code, or
- Open the workspace file `vocabdeck.code-workspace`

Main files:
- `server.py` — Python backend + SQLite + static file server
- `static/index.html` — app shell
- `static/styles.css` — styles
- `static/app.js` — frontend logic (import, OCR/photo reading, practice modes)
- `vocabdeck.db` — local SQLite database (created automatically)

## Photo import (local AI)

For photos with no clear `-` / `=` separators, use **Read with AI (local)**:

1. Install [Ollama](https://ollama.com)
2. Pull a vision model:
   ```bash
   ollama pull llama3.2-vision
   ```
3. Make sure Ollama is running, then in VocabDeck click **Read with AI (local)** and pick the photo.

VocabDeck uses local Ollama (`http://localhost:11434`) by default when no API key is set. If a cloud OpenAI-compatible key is configured (`VOCABDECK_AI_API_KEY` or key in the UI), that is used instead.

Optional environment variables:
- `VOCABDECK_AI_MODEL` — model name (default: auto-detect local vision model, fallback `llama3.2-vision`)
- `VOCABDECK_OLLAMA_URL` — Ollama base URL (default `http://localhost:11434`)
- `VOCABDECK_AI_BASE_URL` / `VOCABDECK_AI_API_KEY` — OpenAI-compatible cloud endpoint/key

## Notes

- “Choose photo” uses Tesseract.js (loaded from CDN) for quick local OCR; it works best with a clear, straight printed list.
- AI reading is best for messy/column lists with no separators.
- After photo reading, always review the detected pairs before saving.
