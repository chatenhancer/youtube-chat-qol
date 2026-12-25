import type { BrowserContext, Route } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { installWalkthroughChatFilter } from './walkthrough-chat-filter.ts';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn(() => Promise.resolve()) }));

const endpoint = 'https://www.youtube.com/youtubei/v1/live_chat';

describe('walkthrough chat filter', () => {
  it.each([
    { name: 'polled', path: 'get_live_chat', wrap: (body: unknown) => body },
    { name: 'streamed', path: 'get_live_interactivity', wrap: (body: unknown) => [body] }
  ])('removes real messages from $name chat', async ({ path, wrap }) => {
    const continuations = [{ invalidationContinuationData: { continuation: 'next' } }];
    const { route, fetched } = await handleChatRequest(`${endpoint}/${path}?prettyPrint=false`, {
      continuationContents: {
        liveChatContinuation: { actions: [{ addChatItemAction: {} }], continuations }
      }
    });

    // Reading the stream itself would wait until YouTube closes it.
    expect(route.fetch).toHaveBeenCalledWith({ url: `${endpoint}/get_live_chat?prettyPrint=false` });
    expect(route.fulfill).toHaveBeenCalledWith({
      json: wrap({ continuationContents: { liveChatContinuation: { actions: [], continuations } } }),
      response: fetched
    });
    expect(route.abort).not.toHaveBeenCalled();
  });

  it.each(['get_live_chat', 'get_live_interactivity'])(
    'blocks an unrecognized %s response instead of passing it through',
    async (path) => {
      const { route } = await handleChatRequest(`${endpoint}/${path}`, { unexpected: true });

      expect(route.fulfill).not.toHaveBeenCalled();
      expect(route.abort).toHaveBeenCalledWith('failed');
    }
  );
});

async function handleChatRequest(url: string, body: unknown) {
  const registered: Array<{ handler: (route: Route) => Promise<void>; pattern: RegExp }> = [];
  await installWalkthroughChatFilter({
    addInitScript: vi.fn(),
    route: vi.fn((pattern: RegExp, handler: (route: Route) => Promise<void>) => {
      registered.push({ handler, pattern });
    })
  } as unknown as BrowserContext);
  const fetched = { json: () => Promise.resolve(body) };
  const route = {
    abort: vi.fn(() => Promise.resolve()),
    fetch: vi.fn(() => Promise.resolve(fetched)),
    fulfill: vi.fn(() => Promise.resolve()),
    request: () => ({ url: () => url })
  };
  const match = registered.find(({ pattern }) => pattern.test(url));
  if (!match) throw new Error(`The walkthrough chat filter does not cover ${url}.`);
  await match.handler(route as unknown as Route);
  return { fetched, route };
}
