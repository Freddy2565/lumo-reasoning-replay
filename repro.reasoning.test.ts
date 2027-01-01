/**
 * REPRO: reasoning is stateless across client-tool rounds (Lumo WebClients).
 *
 * Claim: `LumoApiClient.callAssistant()` (lumo-api-client/core/client.ts) rebuilds the
 * chat-completions request from `currentTurns` at the start of every client-tool round.
 * Turns carry only {role, content, images} — there is no reasoning field — so whatever
 * reasoning the model emitted in round N is never sent back in round N+1. Round N+1 is a
 * fresh inference: the model re-derives prior conclusions from scratch, while the chain has
 * grown by one narration + tool_call + tool_result, so per-round reasoning grows and total
 * reasoning grows ~quadratically with the number of rounds.
 *
 * This test feeds two rounds (round 1: reasoning + tool_call; round 2: prose) and asserts:
 *   1. two message requests were sent (the loop really runs a second round), and
 *   2. request #2 carries round 1's reasoning in its message history.
 *
 * Assertion 2 FAILS on today's code — that failure IS the bug. The dumped round-2 body
 * (writeFileSync above) shows the actual message chain: user, assistant narration,
 * lumo_tool_call, tool result, empty assistant. No reasoning field anywhere.
 */
import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';
import { writeFileSync } from 'node:fs';

import type { Api } from '@proton/shared/lib/interfaces/Api';

import type { ChatCompletionsRequest } from './lumo-api-client/types-api';
import { LumoApiClient } from './lumo-api-client/core/client';
import type { ClientToolExecutor, ClientToolResult } from './lumo-api-client/core/client-tools';
import { encryptTurns } from './lumo-api-client/core/encryption';
import { callChatEndpoint } from './lumo-api-client/core/network';
import type { Turn } from './lumo-api-client/core/types';

vi.mock('uuid', () => ({ v4: () => 'request-id' }));
vi.mock('./lumo-api-client/core/encryption', () => ({
    DEFAULT_LUMO_PUB_KEY: 'pub-key',
    encryptTurns: vi.fn(),
}));
vi.mock('./lumo-api-client/core/encryptionParams', () => ({ RequestEncryptionParams: { create: vi.fn() } }));
vi.mock('./lumo-api-client/core/transforms/decrypt', () => ({
    decryptToolCallArguments: async (calls: unknown) => calls,
    makeDecryptionTransformStream: () => new TransformStream(),
}));
vi.mock('./lumo-api-client/core/network', () => ({
    LUMO_CHAT_ENDPOINT: 'ai/v1/chat/completions',
    callChatEndpoint: vi.fn(),
    resumeChatEndpoint: vi.fn(),
}));

const mockedCallChatEndpoint = callChatEndpoint as MockedFunction<typeof callChatEndpoint>;
const mockedEncryptTurns = encryptTurns as MockedFunction<typeof encryptTurns>;

const sse = (payload: object): string => `data: ${JSON.stringify(payload)}\n\n`;
const stream = (body: string): ReadableStream =>
    new ReadableStream({
        start(controller) {
            controller.enqueue(new TextEncoder().encode(body));
            controller.close();
        },
    });

/** Round 1: the model thinks ("REASONING-MARKER"), then calls a tool. */
const reasoningThenToolCall = (marker: string): ReadableStream =>
    stream(
        sse({ choices: [{ index: 0, delta: { reasoning_content: marker } }] }) +
            sse({ choices: [{ index: 0, delta: { content: 'Let me look that up.' } }] }) +
            sse({
                choices: [
                    {
                        index: 0,
                        delta: { tool_calls: [{ index: 0, id: 'call_search', function: { name: 'search', arguments: '{}' } }] },
                    },
                ],
            }) +
            sse({ choices: [{ index: 0, finish_reason: 'tool_calls' }] }) +
            'data: [DONE]\n\n'
    );

/** Round 2: plain prose answer. */
const proseResponse = (text: string): ReadableStream =>
    stream(sse({ choices: [{ index: 0, delta: { content: text } }] }) + 'data: [DONE]\n\n');

const executor: ClientToolExecutor = {
    canExecute: () => true,
    execute: async (calls): Promise<ClientToolResult[]> => calls.map((call) => ({ content: `ran ${call.name}` })),
};

const api = (() => {}) as unknown as Api;
const userTurns = [{ role: 'user' as any, content: 'find my festival tickets' }];
const searchTool = { type: 'function' as const, function: { name: 'search', description: '', parameters: {} } };

const sent = (): ChatCompletionsRequest[] => mockedCallChatEndpoint.mock.calls.map(([, payload]) => payload as ChatCompletionsRequest);
const messageRequests = (): ChatCompletionsRequest[] => sent().filter((r) => r.lumo?.target === 'message');

beforeEach(() => {
    mockedCallChatEndpoint.mockReset();
    mockedEncryptTurns.mockImplementation(async (turns: Turn[]) => turns as any);
});

describe('lumo-api-client: reasoning across client-tool rounds', () => {
    it('sends two message rounds and replays round 1 reasoning in round 2 (fails today)', async () => {
        let round = 0;
        mockedCallChatEndpoint.mockImplementation(async () => {
            round += 1;
            return round === 1 ? reasoningThenToolCall('REASONING-MARKER-round-1') : proseResponse('Here it is.');
        });

        await new LumoApiClient({ enableU2LEncryption: false, enableSmoothing: false }).callAssistant(api, userTurns, {
            clientToolExecutor: executor,
            clientTools: [searchTool],
            enableReasoning: true,
        });

        const requests = messageRequests();
        expect(requests.length).toBe(2);

        // Sameness/sanity: the tool call from round 1 IS in round 2's history.
        const second = JSON.stringify(requests[1]);
        expect(second).toContain('lumo_tool_call');
        expect(second).toContain('ran search');

        writeFileSync('/tmp/round2-body.json', JSON.stringify(requests[1], null, 2));
        // THE ASSERTION: round 1's reasoning should carry over into round 2.
        // It does not — this expectation fails on today's code, which is the bug.
        expect(second).toContain('REASONING-MARKER');
    });
});
