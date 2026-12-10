import { CompactSelect } from '../ui/compact-select';
const field = 'mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:opacity-60';

export function DurationSelect({ value, onChange, minimum = 5, step = 5, disabled = false }: { value: number; onChange: (value: number) => void; minimum?: number; step?: number; disabled?: boolean }) {
    const values = Array.from(new Set([value, ...Array.from({ length: Math.floor((960 - minimum) / step) + 1 }, (_, i) => minimum + i * step)])).sort((a, b) => a - b);
    return <CompactSelect className={field} value={value} disabled={disabled} onChange={(event) => onChange(Number(event.target.value))}>
        {values.map((minutes) => <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ''}（${minutes} 分钟）`}</option>)}
    </CompactSelect>;
}

const mathOptions = ['数学一', '数学二', '数学三'];
const englishOptions = ['英语一', '英语二'];
const mathNames = new Set([...mathOptions, '考研数学', '数学']);
const englishNames = new Set([...englishOptions, '考研英语', '英语']);
const politicsNames = new Set(['考研政治', '政治', '思想政治理论']);

export function SubjectFields({ subjects, onChange }: { subjects: string[]; onChange: (subjects: string[]) => void }) {
    const math = subjects.find((subject) => mathNames.has(subject)) || '';
    const english = subjects.find((subject) => englishNames.has(subject)) || '';
    const politics = subjects.some((subject) => politicsNames.has(subject));
    const professional = subjects.filter((subject) => !mathNames.has(subject) && !englishNames.has(subject) && !politicsNames.has(subject));
    function update(nextMath = math, nextEnglish = english, nextPolitics = politics, nextProfessional = professional) {
        onChange([nextMath, nextEnglish, ...(nextPolitics ? ['考研政治'] : []), ...nextProfessional].filter(Boolean));
    }
    return <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm text-slate-600">数学<CompactSelect className={field} value={math} onChange={(event) => update(event.target.value)}>
            <option value="">不考数学</option>
            {math && !mathOptions.includes(math) && <option value={math}>{math}（原配置，可选择具体类别）</option>}
            {mathOptions.map((value) => <option key={value}>{value}</option>)}
        </CompactSelect></label>
        <label className="text-sm text-slate-600">英语<CompactSelect className={field} value={english} onChange={(event) => update(math, event.target.value)}>
            <option value="">不考英语</option>
            {english && !englishOptions.includes(english) && <option value={english}>{english}（原配置，可选择具体类别）</option>}
            {englishOptions.map((value) => <option key={value}>{value}</option>)}
        </CompactSelect></label>
        <div className="space-y-3 sm:col-span-2">
            {professional.map((subject, index) => <div key={index} className="flex items-end gap-3">
                <label className="min-w-0 flex-1 text-sm text-slate-600">专业课名称{professional.length > 1 ? ` ${index + 1}` : ''}<input className={field} required maxLength={60} placeholder="例如：408 计算机学科专业基础" value={subject} onChange={(event) => update(math, english, politics, professional.map((item, i) => i === index ? event.target.value || ' ' : item))} /></label>
                <button type="button" onClick={() => update(math, english, politics, professional.filter((_, i) => i !== index))} className="pb-3 text-sm text-red-600">移除</button>
            </div>)}
            <button type="button" disabled={subjects.length >= 10} className="text-sm text-blue-600" onClick={() => update(math, english, politics, [...professional, ' '])}>＋ 添加专业课</button>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2"><input type="checkbox" checked={politics} onChange={(event) => update(math, english, event.target.checked)} className="size-4 accent-blue-600" />考政治</label>
        <p className="text-xs text-slate-500 sm:col-span-2">已选科目：{subjects.filter((subject) => subject.trim()).join(' · ') || '尚未选择'}。请按目标院校要求设置。</p>
    </div>;
}

export function TaskSubjectSelect({ value, subjects, onChange }: { value: string; subjects: string[]; onChange: (value: string) => void }) {
    const options = Array.from(new Set([value, ...subjects.filter((subject) => subject.trim()), ...mathOptions, ...englishOptions, '考研政治', '综合备考']));
    return <CompactSelect className={field} value={value} onChange={(event) => onChange(event.target.value)}>{options.map((subject) => <option key={subject}>{subject}</option>)}</CompactSelect>;
}

