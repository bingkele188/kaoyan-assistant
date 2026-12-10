import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { MathMarkdown } from '../ui/math-markdown';
import { RecognizedQuestions } from './RecognizedQuestions';

type Uploaded = { id: string; url: string; width: number; height: number; bytes: number };
const LIMIT = 8 * 1024 * 1024;
type Recognition = { id: string; imageId: string; subject: string; mock: boolean; result: { questions: { text: string }[]; warnings: string[]; needsRetake: boolean; diagramNeedsConfirmation: boolean } };
type Config = { enabled: boolean; mock: boolean; model: string; provider: string | null; maxQuestionChars: number };
export default function PhotoCapture({ active, subject, setSubject, onSolve, onBusyChange }: { active: boolean; subject: string; setSubject: (value: string) => void; onSolve: (prompt: string, recognitionId: string, hint: boolean) => Promise<boolean>; onBusyChange: (value: boolean) => void }) {
    const [image, setImage] = useState<Uploaded | null>(null);
    const [camera, setCamera] = useState(false);
    const [busy, setBusy] = useState(false);
    const [opening, setOpening] = useState(false);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [config, setConfig] = useState<Config | null>(null);
    const [configError, setConfigError] = useState(false);
    const [recognition, setRecognition] = useState<Recognition | null>(null);
    const [recognizing, setRecognizing] = useState(false);
    const [selected, setSelected] = useState<number | null>(null);
    const [text, setText] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [hint, setHint] = useState(false);
    const recognitionRequest = useRef<string | null>(null);
    const requestSubject = useRef(subject);
    function processing(value: boolean) { setBusy(value); onBusyChange(value); }
    function resetRecognition() { setRecognition(null); setSelected(null); setText(''); setConfirmed(false); recognitionRequest.current = null; }
    useEffect(() => {
        const controller = new AbortController();
        void axios.get<Config>('/api/images/recognition-config', { signal: controller.signal }).then(({ data }) => setConfig(data)).catch(() => { if (!controller.signal.aborted) setConfigError(true); });
        return () => controller.abort();
    }, []);
    const input = useRef<HTMLInputElement | null>(null);
    const video = useRef<HTMLVideoElement | null>(null);
    const stream = useRef<MediaStream | null>(null);
    const generation = useRef(0);
    const abort = useRef<AbortController | null>(null);
    const imageRef = useRef<Uploaded | null>(null);
    const locked = useRef(false);
    function closeCamera() { generation.current++; stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; if (video.current) video.current.srcObject = null; setCamera(false); setOpening(false); }
    useEffect(() => {
        if (active) return;
        generation.current++; stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
    }, [active]);
    useEffect(() => () => {
        generation.current++; stream.current?.getTracks().forEach((track) => track.stop()); abort.current?.abort();
        if (imageRef.current) void fetch(`/api/images/${imageRef.current.id}`, { method: 'DELETE', keepalive: true }).catch(() => {});
    }, []);
    useEffect(() => { if (camera && active && video.current && stream.current) { video.current.srcObject = stream.current; void video.current.play().catch(() => setError('无法播放摄像头，请使用上传图片。')); } }, [camera, active]);
    async function openCamera() {
        if (opening || locked.current) return;
        closeCamera(); setError('');
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setError('当前环境不支持摄像头，请使用 HTTPS 或本机 localhost，也可以上传图片。'); return; }
        const token = ++generation.current; setOpening(true);
        try {
            const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
            if (token !== generation.current) { media.getTracks().forEach((track) => track.stop()); return; }
            stream.current = media; setCamera(true);
        } catch { if (token === generation.current) setError('无法打开摄像头，可能未授权、被占用或没有摄像头。请上传图片。'); }
        finally { if (token === generation.current) setOpening(false); }
    }
    async function upload(file: File) {
        if (locked.current) return;
        setError(''); setNotice('');
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > LIMIT) { setError('请上传 JPEG、PNG 或 WebP 图片，单张不超过 8MB。'); return; }
        locked.current = true; processing(true); closeCamera();
        const controller = new AbortController(); abort.current = controller;
        try {
            const base64 = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1] || ''); reader.onerror = () => reject(new Error('读取图片失败')); reader.readAsDataURL(file); });
            const { data } = await axios.post<{ image: Uploaded }>('/api/images', { mime: file.type, base64 }, { signal: controller.signal });
            const previous = imageRef.current; imageRef.current = data.image; setImage(data.image);
            resetRecognition();
            setNotice('图片已上传并校验，尚未进行 AI 识别。');
            if (previous) await axios.delete(`/api/images/${previous.id}`).catch(() => setNotice('新图已上传，旧图清理暂未完成，将按有效期自动清理。'));
        } catch (err) { if (!controller.signal.aborted) setError(axios.isAxiosError(err) ? err.response?.data?.error?.message || '上传失败，请重试。' : '读取图片失败，请重试。'); }
        finally { locked.current = false; abort.current = null; processing(false); }
    }
    async function capture() {
        const element = video.current;
        if (!element?.videoWidth || !element.videoHeight) { setError('摄像头尚未准备好，请稍后拍摄。'); return; }
        const canvas = document.createElement('canvas'); canvas.width = element.videoWidth; canvas.height = element.videoHeight;
        const token = generation.current;
        canvas.getContext('2d')?.drawImage(element, 0, 0);
        canvas.toBlob((blob) => { if (token !== generation.current) return; if (blob) void upload(new File([blob], 'camera.jpg', { type: 'image/jpeg' })); else setError('拍摄失败，请重试。'); }, 'image/jpeg', .95);
    }
    async function remove() {
        if (!image || locked.current) return;
        locked.current = true; processing(true); setError('');
        try { await axios.delete(`/api/images/${image.id}`); imageRef.current = null; setImage(null); resetRecognition(); setNotice('图片已移除。'); }
        catch { setError('移除失败，请重试。'); }
        finally { locked.current = false; processing(false); }
    }
    async function recognize() {
        if (!image || locked.current || !config?.enabled) return;
        locked.current = true; processing(true); setRecognizing(true); setError(''); setNotice(''); setConfirmed(false); closeCamera();
        const controller = new AbortController(); abort.current = controller;
        if (requestSubject.current !== subject) recognitionRequest.current = null;
        requestSubject.current = subject;
        recognitionRequest.current ||= crypto.randomUUID();
        try {
            const { data } = await axios.post<{ recognition: Recognition }>(`/api/images/${image.id}/recognize`, { requestId: recognitionRequest.current, subject }, { signal: controller.signal });
            if (controller.signal.aborted) return;
            setRecognition(data.recognition);
            const questions = data.recognition.result.questions;
            setSelected(questions.length === 1 ? 0 : null); setText(questions.length === 1 ? questions[0].text : '');
            setNotice(questions.length ? '等待校对：请核对题干、选项、数学符号和图形条件，确认后再解答。' : '未识别出完整题目，请重拍或补充清晰图片。');
        } catch (err) {
            setError(controller.signal.aborted ? '已停止识别，可重试。' : axios.isAxiosError(err) ? err.response?.data?.error?.message || '识别失败，请重试。' : '识别失败，请重试。');
            // A lost response can be replayed with the same ID without another charge.
            if (controller.signal.aborted || (axios.isAxiosError(err) && err.response)) recognitionRequest.current = null;
        } finally { abort.current = null; locked.current = false; processing(false); setRecognizing(false); window.dispatchEvent(new Event('model-usage-changed')); }
    }
    async function solve() {
        if (locked.current || !recognition || !text.trim() || !confirmed || selected === null || recognition.subject !== subject) return;
        locked.current = true; processing(true); setError('');
        try { if (!(await onSolve(text.trim(), recognition.id, hint))) setError('解答未完成，校对内容已保留。可重试或返回会话查看错误信息。'); }
        finally { locked.current = false; processing(false); }
    }
    return <div className="studio-photo min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="mx-auto max-w-4xl space-y-4">
        <div><h3 className="text-xl font-semibold">拍照答疑</h3><p className="mt-2 text-sm text-slate-500">上传或拍摄清晰题目，识别后先校对，再由助手分步骤讲解。</p></div>
        <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><h4 className="font-semibold">1. 选择题目图片</h4><label className="text-sm">科目 <select aria-label="拍照答疑科目" disabled={busy} value={subject} onChange={(e) => setSubject(e.target.value)} className="rounded-lg border p-2">{['综合备考', '考研数学', '考研英语', '考研政治', '专业课'].map((s) => <option key={s}>{s}</option>)}</select></label></div>
            <div className="flex min-h-60 items-center justify-center overflow-hidden rounded-xl bg-slate-900 p-3 sm:min-h-80">
                {camera && active ? <video ref={video} muted autoPlay playsInline className="max-h-[50vh] w-full object-contain" aria-label="摄像头预览" /> : image ? <img src={image.url} alt="已上传的题目图片预览" className="max-h-[50vh] max-w-full object-contain" onError={() => setError('图片已过期或无法加载，请重新上传。')} /> : <div className="p-8 text-center text-slate-300"><span className="text-4xl" aria-hidden="true">📷</span><p className="mt-4">拍摄或上传一张题目图片</p><p className="mt-2 text-xs text-slate-400">JPEG / PNG / WebP · 最大 8MB · 1200 万像素以内</p></div>}
            </div>
            {busy && <p role="status" className="text-sm text-blue-600">{recognizing ? '正在识别题目…' : recognition && confirmed ? '正在提交确认题目…' : '正在处理图片…'}</p>}
            {opening && <p role="status" className="text-sm text-blue-600">正在请求摄像头权限…</p>}
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
            {image && <p className="text-xs text-slate-500">预览尺寸 {image.width} × {image.height} · 已去除图片元数据。未用于解答的临时图片24小时后失效；已关联会话或错题的图片随记录保留。</p>}
            <div className="flex flex-wrap gap-3">
                <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="选择题目图片" className="sr-only" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void upload(file); }} />
                <button disabled={busy || opening} onClick={() => input.current?.click()} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm text-white disabled:opacity-50">{image ? '替换图片' : '上传图片'}</button>
                <button disabled={busy || opening} onClick={() => void openCamera()} className="rounded-xl border px-4 py-2.5 text-sm disabled:opacity-50">{image ? '重新拍摄' : '打开摄像头'}</button>
                {camera && active && <button disabled={busy} onClick={() => void capture()} className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm text-white">拍摄并预览</button>}
                {(camera || opening) && <button onClick={closeCamera} className="rounded-xl border px-4 py-2.5 text-sm">关闭摄像头</button>}
                {image && <button disabled={busy} onClick={() => void remove()} className="rounded-xl border px-4 py-2.5 text-sm text-red-600">移除图片</button>}
            </div>
        </section>
        <section className="space-y-4 rounded-2xl border bg-white p-4 sm:p-5">
            <h4 className="font-semibold">2. 识别并校对题目</h4>
            <p className="text-xs leading-6 text-slate-500">{config ? config.enabled ? config.mock ? '当前为模拟识别，仅用于流程测试，结果与图片无关。' : `点击识别将把图片发送至 ${config.provider}（${config.model}）。识别和解答各消耗1次每日AI额度；失败或取消的已发起请求也计次。上传、校对不扣次数。` : '尚未配置支持图片的识别服务，请联系管理员；你仍可使用文字答疑。' : configError ? '识别配置加载失败，请返回会话后重新打开。' : '正在读取识别服务配置…'}</p>
            <div className="flex flex-wrap gap-3"><button disabled={busy || !image || !config?.enabled} onClick={() => void recognize()} className="rounded-lg bg-primary px-4 py-2.5 text-sm text-white disabled:opacity-50">识别题目</button>{recognizing && <button onClick={() => abort.current?.abort()} className="rounded-lg border px-4 py-2 text-sm">停止识别</button>}</div>
            {recognition && <>
                {recognition.mock && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">模拟识别结果，与图片内容无关。真实解答仍使用当前配置的问答模型，可能消耗额度。</p>}
                {recognition.subject !== subject && <p role="alert" className="text-sm text-amber-700">科目已改变，请重新识别题目。</p>}
                {recognition.result.needsRetake && <p className="text-sm text-amber-700">图片可能模糊、截断或缺少条件。建议重拍；如手动补全，请核对后确认。</p>}
                {recognition.result.diagramNeedsConfirmation && <p className="text-sm text-amber-700">题目包含图形，请在下方补充并确认几何、坐标或电路关系。</p>}
                {recognition.result.warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-sm text-amber-800">{recognition.result.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
                {recognition.result.questions.length > 1 && <RecognizedQuestions questions={recognition.result.questions} selected={selected} disabled={busy} onSelect={(i) => { setSelected(i); setText(recognition.result.questions[i].text); setConfirmed(false); }} />}
                {selected !== null && <>
                    <div className="min-w-0 overflow-x-auto rounded-xl border bg-slate-50 p-4"><h5 className="mb-3 text-sm font-medium">题目与公式预览</h5><MathMarkdown text={text || '请补充题目内容'} /></div>
                    <details className="min-w-0 rounded-xl border p-4"><summary className="cursor-pointer text-sm font-medium text-primary">修改题目（文字与公式源码）</summary><p className="mt-3 text-xs leading-6 text-slate-500">此处使用 Markdown / LaTeX 源码修改题目；排版效果会同步显示在上方预览中。修改后请重新勾选确认。</p><label className="mt-2 block text-sm font-medium">识别结果<textarea aria-label="识别结果" disabled={busy} rows={7} maxLength={config?.maxQuestionChars || 4000} value={text} onChange={(e) => { setText(e.target.value); setConfirmed(false); }} className="mt-2 w-full min-w-0 rounded-xl border p-3 font-mono text-sm leading-6" /></label></details>
                    <label className="flex items-start gap-2 text-sm leading-6"><input className="mt-1" type="checkbox" disabled={busy} checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />我已核对当前题目、选项、单位和图形条件，已删去无关题目并补全待确认信息。</label>
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={hint} onChange={(e) => setHint(e.target.checked)} />启发式提示：先给提示，不直接公布答案</label>
                    <button disabled={busy || !confirmed || !text.trim() || text.length > (config?.maxQuestionChars || 4000) || text.includes('【待确认】') || recognition.subject !== subject} onClick={() => void solve()} className="rounded-lg bg-primary px-4 py-2.5 text-sm text-white disabled:opacity-50">确认题目并{hint ? '获取提示' : '解答'}</button>
                </>}
            </>}
        </section>
        <p className="text-xs leading-relaxed text-slate-500">图片私有保存，仅当前账号可访问。确认后的题目将作为独立消息进入当前会话，可连续追问、停止生成和收藏完整解析。AI可能误读符号，请认真校对。</p>
    </div></div>;
}
