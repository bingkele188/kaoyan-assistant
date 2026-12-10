import remarkGfm from 'remark-gfm';
import { createRequire } from 'node:module';
import { test, expect } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { normalizeMathMarkdown } from '../src/lib/math-markdown';
import { RecognizedQuestions } from '../src/components/photo/RecognizedQuestions';

test('renders model inline and display delimiters as KaTeX without changing code', () => {
    const raw = String.raw`结果是 \(\frac{3}{2}\)。
\[
\lim_{x\to 0}\frac{\sin(3x)}{2x}
\]
`;
    const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkMath], rehypePlugins: [rehypeKatex], children: normalizeMathMarkdown(raw) }));
    expect(html).toContain('katex');
    expect(html).toContain('katex-display');
    expect(html).not.toContain('katex-error');
    const code = String.raw`inline: ` + '`\\(x\\)`' + '\n```latex\n\\[x\\]\n```';
    expect(normalizeMathMarkdown(code)).toBe(code);
    expect(normalizeMathMarkdown('$x$ and $$y$$')).toBe('$x$ and $$y$$');
});


test('formula engine and stylesheet package versions match', () => {
    const require = createRequire(import.meta.url);
    const pluginRequire = createRequire(require.resolve('rehype-katex'));
    expect(require('katex/package.json').version).toBe(pluginRequire('katex/package.json').version);
});

test('recognized question choices render complete math and preserve long question conditions', () => {
    const questions = [
        { text: '1. 求极限：' + String.raw`$\displaystyle \lim_{x\to 0}\frac{e^x-1-x}{x^2}$` + '。' },
        { text: '2. 设 $f(x)=x^3-3x$，求函数的单调区间与极值。' },
        { text: '3. 设随机变量 $X$ 服从参数为 $2$ 的泊松分布，求 $P(X=0)$ 和 $E(X)$。' },
        { text: '已知条件。'.repeat(30) + '时间片为 ' + String.raw`$2\,\mathrm{ms}$` + '，进程 $P_1$、$P_2$、$P_3$ 运行时间分别为 $5$、$3$、' + String.raw`$1\,\mathrm{ms}$` + '。请给出完整调度结果。' },
    ];
    const html = renderToStaticMarkup(createElement(RecognizedQuestions, { questions, selected: 0, disabled: false, onSelect() {} }));
    expect(html).toContain('class="katex"');
    expect(html).not.toContain('katex-error');
    expect(html.match(/type="radio"/g)).toHaveLength(4);
    expect(html).toContain('请给出完整调度结果。');
    // KaTeX keeps LaTeX in hidden accessibility annotations; visible text must be rendered.
    const visible = html.replace(/<math[\s\S]*?<\/math>/g, '').replace(/<[^>]*>/g, '');
    expect(visible).not.toContain('\\frac');
    expect(visible).not.toContain('\\mathrm');
    expect(visible).not.toContain('$');
    expect(visible).toContain('泊松分布');
});

test('vocabulary tables and lists produce semantic markup instead of visible separators', () => {
    const text = '| 中文 | 英文 | 搭配 |\n| --- | --- | --- |\n| 急剧上升 | sharp | a sharp rise |\n\n1. **rapid**：迅速的。\n\n2. **steep**：陡峭的。';
    const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm, remarkMath], rehypePlugins: [rehypeKatex], children: text }));
    expect(html).toContain('<table>');
    expect(html).toContain('<th>中文</th>');
    expect(html).toContain('<ol>');
    expect(html).not.toContain('| ---');
});
