import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import { normalizeMathMarkdown } from '../../lib/math-markdown';
import 'katex/dist/katex.min.css';

export function MathMarkdown({ text }: { text: string }) {
    return <div className="study-markdown"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { trust: false, strict: 'ignore', output: 'htmlAndMathml' }]]} components={{ table: ({ children }) => <div className="study-table-scroll"><table>{children}</table></div> }}>{normalizeMathMarkdown(text)}</ReactMarkdown></div>;
}
