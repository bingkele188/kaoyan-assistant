const TypingIndicator = ({ answering = false, photo = false }: { answering?: boolean; photo?: boolean }) => {
    return (
        <div role="status" aria-live="polite" className="my-3 flex w-fit items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-700">
            <span>{answering ? photo ? '正在生成解析…' : '正在生成回答…' : '助手正在思考，请稍候…'}</span>
            <Dot />
            <Dot className="[animation-delay:0.2s]" />
            <Dot className="[animation-delay:0.4s]" />
        </div>
    );
};

type DotProps = {
    className?: string;
};

const Dot = ({ className }: DotProps) => (
    <div
        aria-hidden="true" className={`size-1.5 rounded-full bg-blue-500 motion-safe:animate-pulse ${className}`}
    ></div>
);

export default TypingIndicator;
