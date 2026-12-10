import { MathMarkdown } from '../ui/math-markdown';
import { UserRound, Copy, Check, NotebookPen } from 'lucide-react';
import { BrandMark } from '../ui/brand-mark';
import { useState } from 'react';

export type Message = {
    id?: string;
    content: string;
    role: 'user' | 'bot';
    status?: 'pending' | 'completed' | 'failed';
    imageUrl?: string;
};

type Props = {
    messages: Message[];
    onCollect?: (message: Message) => void;
    collecting?: boolean;
};

const ChatMessages = ({ messages, onCollect, collecting }: Props) => {
    const [copied, setCopied] = useState<string | number | null>(null);
    const [copyError, setCopyError] = useState('');
    async function copy(message: Message, index: number) {
        try { await navigator.clipboard.writeText(message.content); setCopied(message.id || index); setCopyError(''); }
        catch { setCopyError('复制失败，可选中文本后手动复制。'); }
    }

    const onCopyMessage = (e: React.ClipboardEvent) => {
        const selection = window.getSelection()?.toString().trim();
        if (selection) {
            e.preventDefault();
            e.clipboardData.setData('text/plain', selection);
        }
    };
    return (
        <div className="flex flex-col gap-6">
            {messages.map((message, index) => (
                <div
                    key={message.id || index}
                    data-user-turn={message.role === 'user' ? 'true' : undefined}
                    onCopy={onCopyMessage}
                    className={`flex min-w-0 max-w-full items-start gap-2.5 ${message.role === 'user' ? 'self-end sm:max-w-[90%]' : 'w-full self-start'}`}
                >
                    {message.role === 'bot' && <span className="studio-assistant-avatar mt-1 hidden size-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-primary sm:flex"><BrandMark className="size-5" /></span>}
                    <div className={`min-w-0 flex-1 rounded-xl px-4 py-3 ${message.role === 'user' ? 'bg-accent text-slate-900' : 'chat-answer border bg-white text-slate-900 sm:px-5 sm:py-4'}`}>
                        {message.imageUrl && <img src={message.imageUrl} alt="题目来源图片" loading="lazy" className="mb-3 max-h-64 max-w-full rounded-lg object-contain" />}
                        {message.status === 'failed' ? <p className="text-red-600">{message.content}</p> : <MathMarkdown text={message.content} />}
                        {message.role === 'bot' && message.status === 'completed' && <div className="mt-4 flex flex-wrap items-center gap-4 border-t pt-3 text-xs text-slate-500"><button onClick={() => void copy(message, index)} className="inline-flex items-center gap-1.5 hover:text-primary">{copied === (message.id || index) ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}{copied === (message.id || index) ? '已复制' : '复制'}</button>{onCollect && message.id && <button disabled={collecting} onClick={() => onCollect(message)} className="inline-flex items-center gap-1.5 hover:text-primary disabled:opacity-50"><NotebookPen className="size-3.5" aria-hidden="true" />收藏到错题本</button>}</div>}
                    </div>
                    {message.role === 'user' && <span className="mt-1 hidden size-8 shrink-0 items-center justify-center rounded-full bg-accent text-primary sm:flex"><UserRound className="size-4" aria-hidden="true" /></span>}
                </div>
            ))}
            {copyError && <p role="status" className="text-xs text-slate-500">{copyError}</p>}
        </div>
    );
};

export default ChatMessages;
