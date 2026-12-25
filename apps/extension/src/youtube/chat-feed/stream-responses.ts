/**
 * Reader for YouTube's streamed live-chat responses.
 *
 * YouTube holds one request open and appends poll-shaped response objects to an
 * unfinished JSON array. Waiting for the body to end would delay every message
 * until YouTube reconnects, so each object is handed over once it is complete.
 */
export async function readYouTubeChatFeedStream(
  response: Response,
  onObject: (json: string) => void
): Promise<void> {
  const reader = response.body?.getReader();
  if (!reader) return;

  const decoder = new TextDecoder();
  const splitObjects = createJsonObjectSplitter();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      splitObjects(decoder.decode(value, { stream: true })).forEach(onObject);
    }
  } catch {
    // YouTube aborts and reopens this request during normal use.
  }
}

/** Returns the top-level objects completed by each successive piece of text. */
function createJsonObjectSplitter(): (text: string) => string[] {
  let partial = '';
  let depth = 0;
  let inString = false;
  let escaped = false;

  return (text) => {
    const objects: string[] = [];
    let start = 0;
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
      } else if (character === '{') {
        if (depth === 0) start = index;
        depth += 1;
      } else if (depth > 0 && character === '"') {
        inString = true;
      } else if (depth > 0 && character === '}') {
        depth -= 1;
        if (depth > 0) continue;
        objects.push(partial + text.slice(start, index + 1));
        partial = '';
      }
    }
    if (depth > 0) partial += text.slice(start);
    return objects;
  };
}
