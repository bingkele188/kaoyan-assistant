export function followsPrevious(prompt: string) {
    return /(?:上一|上面|上述|前一|前面|刚才|这道题|这个式子|这个单词|这个句子|这一步|那道题|分[母子].{0,10}(?:改|换)|再(?:解释|举|讲)|继续|它的|其含义)/.test(prompt) || /^(?:那|那么|为什么|怎么得出的|还有呢)[？?。！!\s]*$/.test(prompt);
}
export function questionDomain(prompt: string) {
    if (/(?:翻译|英语|英文|词汇|单词|作文|句式|语法)/.test(prompt)) return 'english';
    if (/(?:极限|导数|积分|分母|分子|函数|方程|sin\s*\(|cos\s*\(|\\frac)/.test(prompt)) return 'math';
    return '';
}
