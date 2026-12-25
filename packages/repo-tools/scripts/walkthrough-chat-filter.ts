/* global window */
import type { BrowserContext } from '@playwright/test';
import { setTimeout as delay } from 'node:timers/promises';

const POLL_ENDPOINT = 'get_live_chat';
const STREAM_ENDPOINT = 'get_live_interactivity';
const CHAT_RESPONSE_URL = new RegExp(
  `/youtubei/v1/live_chat/(?:${POLL_ENDPOINT}|${STREAM_ENDPOINT})(?:\\?|$)`
);
// YouTube reopens a finished stream at once instead of waiting like a poll.
const STREAM_REPLY_DELAY_MS = 2_000;

/** Keeps real viewers' messages out of walkthrough recordings. */
export async function installWalkthroughChatFilter(context: BrowserContext): Promise<void> {
  // Hiding native rows does not stop keyword matches from reaching the Inbox.
  // Remove startup history before YouTube or the extension can consume it.
  await context.addInitScript(() => {
    if (window.location.pathname !== '/live_chat') return;
    Object.defineProperty(window, 'ytInitialData', {
      configurable: true,
      set(data) {
        const chat = data?.continuationContents?.liveChatContinuation || data?.contents?.liveChatRenderer;
        if (chat) chat.actions = [];
        Object.defineProperty(window, 'ytInitialData', { configurable: true, writable: true, value: data });
      }
    });
  });
  // Keep native response metadata while excluding subsequent real arrivals.
  // Some sessions stream a JSON array of poll responses. Playwright cannot read
  // an open stream, so answer those requests with one filtered poll at a time.
  await context.route(CHAT_RESPONSE_URL, async (route) => {
    try {
      const url = new URL(route.request().url());
      const streamed = url.pathname.endsWith(`/${STREAM_ENDPOINT}`);
      if (streamed) {
        await delay(STREAM_REPLY_DELAY_MS);
        url.pathname = url.pathname.replace(STREAM_ENDPOINT, POLL_ENDPOINT);
      }
      const response = await route.fetch({ url: url.href });
      const body = await response.json();
      const continuation = body.continuationContents?.liveChatContinuation;
      if (!continuation) throw new Error('Missing live-chat continuation in walkthrough capture.');
      continuation.actions = [];
      await route.fulfill({ response, json: streamed ? [body] : body });
    } catch {
      // Navigation or shutdown can interrupt a response; never pass it through.
      await route.abort('failed').catch(() => undefined);
    }
  });
}
