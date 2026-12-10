// Normalize common model LaTeX delimiters before Markdown consumes backslashes.
// Leave fenced and inline code untouched.
export function normalizeMathMarkdown(text: string) {
    return text.split(/(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/g).map((part, index) => {
        if (index % 2) return part;
        return part.replace(/\\\[([\s\S]*?)\\\]/g, (_match, formula: string) => `\n\n$$\n${formula.trim()}\n$$\n\n`)
            .replace(/\\\(([\s\S]*?)\\\)/g, (_match, formula: string) => `$${formula.trim()}$`);
    }).join('');
}
