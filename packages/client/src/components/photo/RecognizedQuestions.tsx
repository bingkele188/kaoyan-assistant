import { useId } from 'react';
import { MathMarkdown } from '../ui/math-markdown';

export function RecognizedQuestions({ questions, selected, disabled, onSelect }: {
    questions: { text: string }[];
    selected: number | null;
    disabled: boolean;
    onSelect: (index: number) => void;
}) {
    const groupId = useId();
    return <fieldset disabled={disabled} className="min-w-0 space-y-3">
        <legend className="mb-3 text-sm font-medium">检测到多道题，请选择本次要解答的一道，再删除无关内容：</legend>
        {questions.map((question, index) => {
            const id = `${groupId}-${index}`;
            return <div key={index} className={`min-w-0 rounded-xl border p-4 ${selected === index ? 'border-primary bg-accent/40' : 'bg-white'}`}>
                <div className="mb-2 flex items-center gap-2">
                    <input id={id} type="radio" name={groupId} checked={selected === index} onChange={() => onSelect(index)} className="size-4 shrink-0 accent-primary" />
                    <label htmlFor={id} className="cursor-pointer text-sm font-medium">题目 {index + 1}</label>
                </div>
                <div className="max-h-64 min-w-0 overflow-auto pl-6" aria-label={`题目 ${index + 1} 内容`}><MathMarkdown text={question.text} /></div>
            </div>;
        })}
    </fieldset>;
}
