# Nova — AI chat with live web search

A Claude/ChatGPT-style chat bot that runs entirely in the browser (and inside VS Code). Answers are grounded in live web sources and include numbered citations.

## Features

- Streaming answers with markdown and syntax-highlighted code blocks
- Live web search (Bing via r.jina.ai, Wikipedia, DuckDuckGo) with page reading
- Numbered citations `[1]` and a source list under each answer
- Conversation history (saved in the browser)
- Dark / light theme, responsive mobile layout
- No API keys required (Pollinations for the model, public search endpoints)

## Run locally

```bash
npm install   # optional, no dependencies
npm run dev   # serves http://127.0.0.1:5173
```

Or in VS Code: run the **Nova: serve** task, then **Nova: open in browser**.

## Smoke test

```bash
node scripts/smoke.mjs "your question"
```

## Deploy

Hosted on GitHub Pages from the `main` branch: https://srikanthathina.github.io/nova-chat/

## Notes

- The model (Pollinations `openai-fast`) and search endpoints are free, keyless, and rate-limited. Answers may be slow during peak usage.
- Sources are best-effort; verify important facts.
