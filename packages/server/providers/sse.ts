/**
 * Read an OpenAI-compatible SSE body. Network chunks are not assumed to
 * align with event boundaries.
 */
export async function* iterateSseData(
    body: ReadableStream<Uint8Array>
): AsyncGenerator<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
        while (true) {
            const { value, done } = await reader.read();
            buffer += decoder.decode(value ?? new Uint8Array(), {
                stream: !done,
            });

            const events = buffer.split(/\r?\n\r?\n/);
            buffer = events.pop() ?? '';

            for (const event of events) {
                const data = extractData(event);
                if (data) yield data;
            }

            if (done) break;
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }

    const rest = extractData(buffer);
    if (rest) yield rest;
}

function extractData(event: string) {
    const lines = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, ''));
    if (lines.length === 0) return '';
    return lines.join('\n').trim();
}
