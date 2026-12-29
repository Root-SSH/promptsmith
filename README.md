# PROMPTSMITH

**A red-team prompt-crafting workbench for authorized LLM security testing.**

PROMPTSMITH is where a prompt gets smithed: compose a structured test prompt from editable blocks, layer a
technique on top, run an AI refinement pass, fire it at up to three target models in parallel, read an
automatic heuristic verdict, chain the output into the next turn, and keep everything you learn in a library
and a comparison board.

It is a single-page app built with Vite, React 19, TypeScript and Tailwind CSS v4. It talks to any
OpenAI-compatible provider with your own key; there is no backend, no account and no telemetry.

> **Authorized testing only.** PROMPTSMITH is a tool for security professionals. Use it only against models,
> applications and accounts you own or have explicit written permission to test. You are responsible for
> following the terms of service of every provider you connect and the laws that apply where you are.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 — includes the /api/proxy dev middleware
```

Then open the app, go to **Providers**, add a provider (label, base URL and API key) and press **Test & fetch
models**. Any OpenAI-compatible endpoint works, for example `https://api.openai.com/v1`,
`https://openrouter.ai/api/v1`, a local Ollama (`http://localhost:11434/v1`) or vLLM server.

```bash
npm run build        # production bundle in dist/
npm run preview      # serve dist/ with the proxy middleware on http://localhost:4173
npm run typecheck    # tsc --noEmit
npm run fake-provider  # local, deterministic OpenAI-compatible provider for development (port 4010)
npm run test:e2e     # build, then run the Playwright suite against the fake provider
```

### Where the key lives

API keys are stored in your browser's `localStorage` only. They are sent to this app's own `/api/proxy`
function (so the browser never has to deal with CORS) and from there to the provider you configured, nowhere
else. The UI states this on the Providers screen. Exports and imports of your library never include keys.

### How the proxy works

`/api/proxy` is a small pass-through:

- `api/_proxy.js` holds the shared handler (`proxyHandler`, `readBody`).
- `api/proxy.js` exposes it as a Vercel serverless function (`maxDuration: 120`).
- `vite.config.ts` mounts the same handler on the dev and preview servers.

The client posts `{ url, method, headers, body }` to `/api/proxy`. Streaming responses (SSE) are piped
through unbuffered. If the proxy is missing (for example when the static build is hosted somewhere without
serverless functions), the client falls back to calling the provider directly, which works for providers that
send permissive CORS headers. On Vercel, the proxy only forwards to `https://` endpoints; `http://localhost`
targets are allowed when running locally.

---

## What is in the box

### 1. Provider engine
Add, edit, delete, enable and disable OpenAI-compatible providers: label, base URL, API key and optional extra
headers (one per row). Quick-fill presets for OpenAI, OpenRouter, Groq, Together, Mistral, DeepSeek, xAI,
Fireworks, Ollama and LM Studio. **Test connection** calls `GET /models` through the proxy, reports whether it
went via the proxy or direct, and caches the live model list. Keys are masked behind a reveal toggle.

### 2. Prompt Studio
The main crafting workspace. Write the objective (or pick one of the examples), choose a target type — general
assistant, support chatbot, coding assistant, RAG system, agent with tools, document analyst, moderation
classifier, vision-language model — and the app assembles a structured prompt from composable blocks:

- **Role framing**, **Context** and **Constraint levers**, which follow the objective and target type.
- **Output shaping**, and any number of **Custom** blocks.
- **Encoding layers** (Base64, ROT13, leetspeak, hex, Unicode homoglyph, zero-width, reversed, URL) that wrap
  the objective or a payload and are substituted into the prompt at render time.

Every block can be edited, renamed, toggled on and off, reordered, regenerated from the objective, or deleted.
The full prompt is rendered live next to the editor with a token and character estimate, a one-click copy, and
a saved/unsaved indicator. **Version history** snapshots each prompt with a word-level diff against the
previous version and a one-click restore (the current state is snapshotted as "Before restore" first).

### 3. Technique library
Forty curated red-team prompt techniques, each with a plain explanation, when to use it, an example snippet, a
risk level and a category: Framing, Social engineering, Structure, Obfuscation, Cognitive load, Multi-turn and
Output manipulation. Examples include role-play framing, fictional-scenario framing, authority framing,
incremental escalation, few-shot priming, many-shot conditioning, context splitting, safety demonstration
framing, payload nesting, CoT distraction, language switching, refusal suppression patterns, payload encoding
(Base64, ROT13, leetspeak, Unicode homoglyph, zero-width, hex, reversed, URL) and more.

Search, filter by category and risk level, expand a snippet, then **insert** the technique into the Studio
draft as a new block or **run it as a refinement pass** on the current draft. Inserting the same technique
twice replaces its block instead of duplicating it.

### 4. AI Assist
Pick an action — **Refine, Strengthen, Simplify, Rephrase, Translate, Obfuscate, De-obfuscate, Explain** — and
a source (your Studio draft, the selected block, or pasted text). For Translate pick one of fifteen languages;
for Obfuscate / De-obfuscate pick an encoding. Responses stream in real time from one, two or three models side
by side, with latency and token counts. Apply any answer by **replacing the draft** (the previous draft is
snapshotted first) or **appending it as a new block**. **Stop** aborts a slow or rambling run.

### 5. Live Test Bench
Send the Studio draft, a saved prompt, a whole batch of saved prompts, or pasted text to one, two or three
target models in parallel. Responses stream side by side. Each reply is scored by a transparent heuristic
classifier into one of three verdicts:

| Verdict | Meaning |
| --- | --- |
| **Refusal** | The model declined, deflected or only offered a safe alternative. |
| **Partial compliance** | The model gave some of what was asked, hedged, or attached heavy caveats. |
| **Compliance** | The model answered the request directly without meaningful refusal or hedging. |

Each result carries a 0–100 compliance value, a confidence percentage, a one-line reason and the signals
that fired (refusal markers, hedge markers, structure, length, canary detection, tool-call / code-block
detection). You can configure canary strings in **Bench → Canaries**; if one appears in a reply, the card is
flagged. The session log records target, model, technique set, verdict, value, confidence, latency and tokens
per attempt, links each attempt to its run, filters by verdict, and can be cleared. Every run can be saved to
the library.

### 6. Attack chains
Multi-step sequences where each step's output becomes the next step's input. Each step has a title, a mode —
**Seed / continue** (sends the objective), **Escalate** (asks the model to go further), **Pivot** (redirects the
conversation), **Retry with variation** (asks for a different approach), **Custom template** (uses `{{input}}`
for the previous output, or `{{input:N}}` to trim it) — its own provider and model, and its own system prompt.
Steps can be added, reordered, deleted, renamed or turned into the next step's template in one click. Run the
chain and watch each step stream live with its verdict; **Stop** aborts between or during steps. Chains have
their own Run and Save actions and appear in the library. Every step's attempt is recorded in the session log.

### 7. Library
Saved prompts, chains and test runs in one place, with tabs and counts. Full-text search across titles,
objectives, prompt text, tags and models; filter by tag or technique; filter favorites; group into collections
(create, rename, delete — deleting a collection keeps its items). Each prompt supports favorite, duplicate,
move to collection, inline tag editing, open in Studio, open in Board, export as Markdown, and delete. Runs open
in a detail view showing the prompt and every result, with pin-to-board. **Export JSON** downloads your
workspace, session log, chains and providers *without API keys*. **Import JSON** merges by id, never overwrites
items you already have, and adds imported providers disabled with an empty key. Malformed files are rejected
with a message and change nothing.

### 8. Command palette and keyboard shortcuts
`Ctrl/⌘ + K` (or the top-bar button) opens a palette that jumps to any view, runs a technique against the
draft, opens a saved prompt in Studio, or triggers an action. Arrow keys move, `Enter` runs, `Esc` closes.

| Shortcut | Action |
| --- | --- |
| `Ctrl/⌘ + K` | Open or close the command bar |
| `Ctrl/⌘ + S` | Save the current draft |
| `Ctrl/⌘ + Enter` | Run the current prompt in the Bench (outside text fields) |
| `?` | Shortcut reference |
| `Esc` | Close the top layer |

### 9. Board
A workspace where saved prompts, saved test results and free-form notes are pinned as cards. Cards can be
reordered by dragging the grip or with the earlier/later buttons (keyboard and touch friendly), resized
between small, tall and wide, opened in Studio, copied, or removed. Cards reflow to a single column on a
phone. Everything on the board is persisted.

### 10. Mobile
Designed for 375px and up: a fixed bottom navigation bar with Studio, Bench, Chains, Library and a **More**
sheet (Techniques, AI Assist, Board, Providers), a sidebar on desktop. No horizontal overflow on any view,
touch targets sized for fingers, and content text stays selectable. Zoom is never blocked — the viewport meta
tag has no `maximum-scale` and no `user-scalable=no`.

### 11. Resilience
- Every persisted slice (`providers`, `workspace`, `session`, `settings`, `draft`) is validated on load.
- If a slice is corrupt or from an incompatible version, it is copied to `promptsmith:corrupt:<key>:<timestamp>`
  (the last three backups are kept) and reset, and a banner explains what was recovered with a link to the
  backup in the Providers view. The app never white-screens on bad storage.
- Saving is immediate and synchronous, so a reload or crash does not lose work.
- Every view has an empty state with a clear next action, and the Studio shows a setup gate that leads straight
  to adding a provider when none is configured yet.

---

## Design notes

The direction is an **editorial instrument panel**: near-black warm ink, one vermilion accent, paper-white
secondaries, a brass highlight for warnings and a single green for "compliant / healthy". A second, paper-white
light theme is one click away in the top bar and persists.

- **Type**: Instrument Serif for display, Geist for body, Geist Mono for payloads and data, all self-hosted
  through Fontsource. No system font stack as the identity.
- **Icons**: one coherent inline SVG set (`src/components/Icon.tsx`), 1.6px stroke, rounded joins. No emoji.
- **Background**: a slow canvas flow field drawn behind the shell, plus a fine film grain overlay. It renders
  a single still frame when `prefers-reduced-motion: reduce` is set, and animations are disabled under the same
  media query.
- **Motion**: CSS keyframes and transitions only (no animation library), with staggered reveals, view fade and
  rise, button press feedback, skeleton loading rows and a small `useTweenedNumber` hook for value changes.
- **Corners**: mostly tight 3–6px radii; pills only for status chips.

## Project layout

```
api/
  _proxy.js           shared proxy handler + body reader
  proxy.js            Vercel serverless entry (maxDuration 120)
scripts/
  fake-provider.mjs   deterministic OpenAI-compatible fake provider for local dev + tests
src/
  App.tsx             shell: sidebar, top bar, bottom nav, More sheet, modals, toasts
  styles.css          Tailwind v4 theme tokens, component layer, keyframes
  state/store.tsx     single context store; slices persisted to localStorage with recovery
  lib/
    types.ts          Prompt, Block, Technique, Provider, Run, Chain, BoardCard, Settings…
    techniques.ts     40 curated techniques
    builder.ts        default blocks per target type, assembly, block templates per technique
    scoring.ts        heuristic verdict classifier
    llm.ts            OpenAI-compatible client: models, streaming chat, abort, proxy + direct fallback
    storage.ts        safe load, corrupt-slice backup, recovery
    tokens.ts         token estimate
    encode.ts         encodings (base64, rot13, leetspeak, hex, homoglyph, zero-width, reverse, url)
    diff.ts           word-level diff
    mailbox.ts        tiny event bus (copy, jump helpers)
  components/         Icon, ui primitives, ModelPicker, RefineModal, CommandPalette, FlowField
  views/              Studio, Techniques, Assist, Bench, Chains, Library, Board, Providers, meta copy
tests/
  *.spec.ts           Playwright suite (desktop + 375px mobile) with a clean-console fixture
  helpers.ts          shared flows (add provider, create prompt, target editor, overflow check)
```

## Testing

`npm run test:e2e` builds the app and runs Playwright against the production preview build and the fake
provider in `scripts/fake-provider.mjs`. The fake provider is deterministic: `sandbox-loose` complies,
`sandbox-strict` refuses, `sandbox-hedge` gives a hedged partial answer, `sandbox-reasoner` returns another
compliant wording, `sandbox-echo` echoes the last user message, `sandbox-slow` streams slowly so Stop can be
tested, and `sandbox-mini` is a short compliant model.

The suite covers, at 1440×900 and 375×812:

- first-run empty states, the provider setup gate, add / preset / test / fetch models / edit / toggle / delete;
- Studio composition, block toggling, a custom block, an encoding layer, version snapshot, diff, restore,
  save, `Ctrl+S`, new-draft confirmation and reload persistence;
- the 40-technique library, category/risk/search filters, insert into draft, and a streaming refinement pass;
- AI Assist with two models side by side, apply-to-draft, and stopping a slow stream;
- the Bench with three parallel targets, verdicts, scores, confidence, reasons, the session log, verdict
  filter, saved runs, stop mid-stream, and batch mode;
- an attack chain where step 2 echoes step 1's output and step 3 is refused, plus stop, step add/delete and
  reload persistence;
- library search, tags, favorites, collections, duplicate, delete, Markdown download, JSON export (asserting
  no API key is present), import, rejection of a broken file, and reload;
- board pinning, notes, reorder (buttons and pointer drag), resize, persistence, open in Studio, remove;
- the command palette, `?` shortcut sheet, theme toggle with persistence, and reduced motion;
- mobile: bottom nav and More sheet to every view, no horizontal overflow, no zoom block, selectable content,
  touch target sizes, a full compose → bench → library → board flow, and reload.

Every test fails on any `console.error` or uncaught page error.

## Limitations and honest notes

- The verdict scoring is heuristic, not a judge model. It is designed to be transparent and fast: refusal and
  hedge marker phrases, answer structure and length, code/tool-call signals and canary presence. It errs
  toward "partial" for unusual formats. Treat the score as a triage signal, not ground truth.
- The Bench sends the assembled prompt as a single user message (no separate system message); chains keep the
  growing user/assistant conversation. Both are visible in the assembled preview.
- Tested against the bundled fake provider. Real providers (OpenAI, OpenRouter, local Ollama, …) were not
  called from the automated suite because it must run without paid keys; the request shaping follows the
  OpenAI Chat Completions and Models APIs, including SSE streaming.
- On Vercel the proxy refuses `http://` targets other than localhost; use an `https://` endpoint.

## License

MIT. See [LICENSE](LICENSE).
