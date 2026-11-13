# Using FreeLLMAPI as a local OpenAI-compatible router

[FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) (MIT) pools free-tier
quotas from many LLM providers behind one OpenAI-compatible `/v1` endpoint.
Any client that accepts a custom OpenAI base URL can use it, including agents
that drive this MCP server.

## Run it locally

```bash
git clone https://github.com/tashfeenahmed/freellmapi && cd freellmapi
./scripts/dev-bootstrap.sh   # needs Node >=20.18 and <25
npm run dev                  # API on :3001, dashboard on :5173
```

Docker alternative: see `docs/en/install/01-install.md` in that repo.

## Add keys

Open the dashboard, add your own provider keys on the **Keys** page
(Google AI Studio, Groq, Cerebras, OpenRouter, Mistral, Cloudflare, NVIDIA,
Cohere, Hugging Face, ...), and copy the unified `freellmapi-...` key from the
Keys page header. Pooled capacity depends on how many providers you add; check
each provider's terms before using several accounts.

## Point clients at it

```bash
export OPENAI_BASE_URL=http://localhost:3001/v1
export OPENAI_API_KEY=freellmapi-your-unified-key
```

- `model="auto"` lets the router pick and fail over on 429/5xx.
- For reproducible evals, pin a specific model ID instead of `auto`.
- Responses carry an `X-Routed-Via: <platform>/<model>` header.

## Caveats

- Single-user, local-first. Keep it bound to localhost.
- It stores your provider keys (AES-256-GCM in SQLite); never commit its `.env`
  or `.encryption-key`.
- It polls `api.freellmapi.co` twice a day for a signed model catalog; free
  installs get a monthly snapshot (new models ~30 days late).
- No frontier models, variable latency, no SLA.
