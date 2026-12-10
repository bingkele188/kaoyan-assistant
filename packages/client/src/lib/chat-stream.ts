export async function readChatStream(response: Response, onDelta: (text: string) => void) {
    if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(data?.error?.message || '请求失败，请重新登录或稍后重试。');
    }
    if (!response.body) throw new Error('浏览器无法读取回答流。');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let complete = false;
    function parse(event: string) {
        const text = event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (!text) return;
        const data = JSON.parse(text);
        if (data.type === 'error') throw new Error(data.message || '生成失败。');
        if (data.type === 'delta' && typeof data.text === 'string') onDelta(data.text);
        if (data.type === 'done') complete = true;
    }
    try {
        while (true) {
            const { value, done } = await reader.read();
            buffer += decoder.decode(value, { stream: !done });
            const parts = buffer.split(/\r?\n\r?\n/);
            buffer = parts.pop() || '';
            for (const part of parts) parse(part);
            if (done) break;
        }
        if (buffer.trim()) parse(buffer);
        if (!complete) throw new Error('连接中断，回答未完整保存，请刷新记录。');
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
