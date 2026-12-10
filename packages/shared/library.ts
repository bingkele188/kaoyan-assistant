// Public configuration shared by the client and server; never include credentials here.
export const mathModules = ['高等数学', '线性代数', '概率论与数理统计'] as const;
export const subjects = {
    math: { label: '数学', modules: mathModules, description: '高数、线代与概率统计，按知识点补基础。' },
    english: { label: '英语', modules: ['词汇', '语法与长难句', '阅读理解', '完形填空', '新题型', '翻译', '写作'], description: '按题型补强，注意英语一、英语二的适用范围。' },
    politics: { label: '政治', modules: ['马克思主义基本原理', '毛泽东思想和中国特色社会主义理论体系概论', '习近平新时代中国特色社会主义思想概论', '中国近现代史纲要', '思想道德与法治', '形势与政策及当代世界经济与政治'], description: '按知识模块复习，年度内容请核对适用年份。' },
} as const;
export type Subject = keyof typeof subjects;
export const subjectIds = Object.keys(subjects) as [Subject, ...Subject[]];
export const resourceTypes = ['视频课程', '免费资料'] as const;
export const learningStages = ['基础', '强化', '冲刺'] as const;
export const materialTypes = ['知识总结', '公开讲义', '习题', '其他学习资料'] as const;
export const englishScopes = ['英语一', '英语二', '通用'] as const;
export function isSubject(input: unknown): input is Subject { return typeof input === 'string' && Object.hasOwn(subjects, input); }
export function validModule(subject: Subject, module: string) { return !module || (subjects[subject].modules as readonly string[]).includes(module); }
export function validYear(value: string) { return value === '' || value === '通用' || /^(20\d{2}|2100)$/.test(value); }
