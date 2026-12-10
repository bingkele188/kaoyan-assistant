import { Send } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Button } from '../ui/button';
import type { KeyboardEvent } from 'react';

export type ChatFormData = {
    prompt: string;
};

type Props = {
    onSubmit: (data: ChatFormData) => void;
    disabled?: boolean;
};

const ChatInput = ({ onSubmit, disabled = false }: Props) => {
    const { register, handleSubmit, reset, formState } =
        useForm<ChatFormData>();

    const submit = handleSubmit((data) => {
        if (disabled) return;
        reset({ prompt: '' });
        onSubmit(data);
    });
    const handleKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            submit();
        }
    };

    return (
        <form
            className="relative h-28 shrink-0 rounded-xl border border-slate-200 bg-white p-3 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100"
            onSubmit={submit}
            onKeyDown={handleKeyDown}
        >
            <textarea
                {...register('prompt', {
                    required: true,
                    validate: (data) => data.trim().length > 0,
                })}
                disabled={disabled}
                aria-label="考研问题"
                className="h-full w-full resize-none overflow-y-auto border-0 bg-transparent pr-12 pb-5 text-[15px] leading-6 focus:outline-0"
                placeholder="输入你的问题，一起理清思路…"
                maxLength={4000}
            />
            <Button
                className="absolute right-3 bottom-3 size-9 rounded-lg bg-primary text-white hover:bg-blue-700"
                disabled={disabled || !formState.isValid}
                aria-label="发送问题"
            >
                <Send className="size-4" aria-hidden="true" />
            </Button>
            <span className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-slate-400">Enter 发送 · Shift + Enter 换行</span>
        </form>
    );
};

export default ChatInput;
