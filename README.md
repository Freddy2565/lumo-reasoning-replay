# lumo-repro — reproduction for: reasoning is stateless across client-tool rounds

Standalone harness for `ProtonMail/WebClients` → `packages/lumo-api-client`
(commit `eda401b`, 2026-12-31). No monorepo install, no private registry:
only `lumo-api-client` sources + two tiny stubs for the non-relative imports.

## What this shows

`LumoApiClient.callAssistant()` (core/client.ts) rebuilds the chat request from
`currentTurns` at the start of every client-tool round. A turn has no reasoning
field (`WireTurn` = role/content/images), so reasoning streamed in round N is
never sent back in round N+1. Every round is a fresh inference; the chain grows
by narration + tool_call + tool_result per round, so per-round reasoning grows
and the total grows ~quadratically.

## Run it

    npm install
    npx vitest run repro.reasoning.test.ts   # FAILS on unpatched sources — that is the bug
    npx vitest run lumo-api-client/core/client.test.ts  # 71/71 pass, harness sanity

The assertions in the repro:
- two message requests are sent (the tool loop really runs a second round),
- request #2 carries `lumo_tool_call` + `tool` result (history is there),
- request #2 carries round 1's reasoning (`REASONING-MARKER`) — **fails today**.

Untouched output of the round-2 request body: `round2-body.json`.
Evidence: the `messages` array is user, assistant narration, lumo_tool_call,
tool result, empty assistant — `reasoning_effort: "high"`, no reasoning
anywhere.

## Example fix (`fix.diff`, `lumo-api-client.fixed/`)

Three small edits, all in `lumo-api-client`:
1. `types-api.ts` — `WireTurn.reasoning?: string`, `ChatCompletionsMessage.reasoning_content?: string`
2. `core/chat-completions.ts` — `serializeMessages()` emits `reasoning_content` when a turn has reasoning
3. `core/client.ts` — `roundChunkCallback` accumulates `target === 'reasoning'` chunks into
   `roundReasoning`; `withAssistantReply(turns, reply, reasoning)` attaches it to the
   assistant turn; reset per round.

With the fix: `repro.reasoning.test.ts` passes, the existing suite stays 71/71,
and round-2's body contains
`{"role":"assistant","content":"Let me look that up.","reasoning_content":"REASONING-MARKER-round-1"}`.
After-body saved as `round2-body.fixed.json`.

To test the fixed variant: point `vitest.config.ts` `include`/imports at
`lumo-api-client.fixed` (or copy it over `lumo-api-client`), or apply `fix.diff`:

    patch -p0 < fix.diff   # from this folder, paths are lumo-api-client/…

## Caveats (for the issue)

- This is the client-tool path (client tools / desktop connectors). Whether the
  server-side loop (server tools like web_search) also drops reasoning is not
  observable from public source.
- `reasoning_content` is OpenAI-compatible; whether the Lumo scheduler/vLLM
  wants it on `assistant` messages (like the `lumo_tool_call` role comment
  says it re-emits structured calls) is a design choice for the fix — maybe the
  conclusion summary is the better payload. The point of the diff is to show
  the replay point exists and the repro flips green.
