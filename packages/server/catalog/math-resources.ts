import { validateResources } from './resource-types';
import { mathAdditions } from './additional-resources';
export { validateResources } from './resource-types';
export type { Resource as MathResource } from './resource-types';
export { mathModules, resourceTypes, learningStages, materialTypes } from '../../shared/library';

// IDs are permanent. Set published=false to withdraw a resource without losing favorites.
// Verified on 2026-12-10: Bilibili public metadata API (owner, title, chapters,
// charge flag); MIT original course pages. See LIBRARY.md for scope/limitations.
const common = { source: 'MIT OpenCourseWare', lastVerifiedDate: '2026-12-10', published: true, availability: '官方免费公开；英语内容。境外视频播放受网络环境影响，可在原站查看下载选项。' };
const bilibili = { source: 'Bilibili · 宋浩老师官方', teacher: '宋浩 / 宋浩老师官方', lastVerifiedDate: '2026-12-10', published: true, availability: '已核对官方账号及公开分集目录，接口未标为付费合集；未逐集验证播放权限，具体免费范围以 B 站当前页面为准。' };
export const mathResources = validateResources([
    { ...bilibili, id: 'math-bilibili-calculus-001', title: '高等数学 · 全程教学视频 2.0', type: '视频课程', module: '高等数学', stages: ['基础', '强化'], description: '宋浩老师官方发布的高数分集课程，适合打基础及按章节补弱。大学数学教学，需配合自身考研大纲和真题安排学习，不是当年考研押题课。', url: 'https://www.bilibili.com/video/BV1CAxaeHEeH/', tags: ['Bilibili', '中文', '宋浩', '极限', '导数', '积分'], featured: true, order: 10 },
    { ...bilibili, id: 'math-bilibili-linear-001', title: '线性代数 · 教学视频 3.0', type: '视频课程', module: '线性代数', stages: ['基础', '强化'], description: '宋浩老师官方线代课程目录，涵盖行列式、矩阵、向量等内容。适合按知识点补基础与复习，学习范围请结合报考数学类别筛选。', url: 'https://www.bilibili.com/video/BV1d7wAzsE8V/', tags: ['Bilibili', '中文', '宋浩', '行列式', '矩阵', '向量'], featured: true, order: 20 },
    { ...bilibili, id: 'math-bilibili-probability-001', title: '概率论与数理统计 · 教学视频 2.0', type: '视频课程', module: '概率论与数理统计', stages: ['基础', '强化'], description: '宋浩老师官方概率统计课程，从排列组合等预备知识到概率和统计章节，适合基础复习及按章查漏补缺；并非考研专属全程班。', url: 'https://www.bilibili.com/video/BV1JXppejE8q/', tags: ['Bilibili', '中文', '宋浩', '概率分布', '期望', '统计推断'], featured: true, order: 30 },
    { ...common, id: 'math-calculus-notes-001', title: '单变量微积分 · 分章公开讲义', type: '免费资料', module: '高等数学', stages: ['基础', '强化'], materialType: '公开讲义', description: 'MIT 18.01 官方讲义索引，含极限、连续性、求导法则与积分等章节 PDF。英语材料，适合配合课本查漏补缺。', url: 'https://ocw.mit.edu/courses/18-01-single-variable-calculus-fall-2006/resources/lecture-notes/', tags: ['英语', 'PDF', '极限', '导数', '积分'], featured: false, order: 20 },
    { ...common, id: 'math-linear-video-001', title: '线性代数 · MIT 18.06', type: '视频课程', module: '线性代数', stages: ['基础', '强化'], teacher: 'Gilbert Strang', description: '英语补充课程，侧重矩阵、向量空间与特征值的直观理解。官方课堂视频目录，需另配考研题训练。', url: 'https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/video_galleries/video-lectures/', tags: ['英语', '矩阵', '向量', '特征值', '概念理解'], featured: false, order: 100 },
    { ...common, id: 'math-linear-exercises-001', title: '线性代数 · 公开试题与参考解答', type: '免费资料', module: '线性代数', stages: ['强化', '冲刺'], materialType: '习题', description: 'MIT 18.06 官方课堂考试与解答索引，可选做矩阵、线性方程组等相关题。英语题目，难度和范围不等同于考研真题。', url: 'https://ocw.mit.edu/courses/18-06-linear-algebra-spring-2010/pages/exams/', tags: ['英语', 'PDF', '习题', '矩阵', '参考解答'], featured: false, order: 40 },
    { ...common, id: 'math-probability-notes-001', title: '概率论与统计 · MIT 18.05 公开讲义', type: '免费资料', module: '概率论与数理统计', stages: ['基础', '强化'], materialType: '公开讲义', description: '官方概率与统计阅读材料索引，含概率及统计合订 PDF。可按条件概率、分布、期望、方差、统计推断等知识点查阅；英语材料，范围与考研不完全一致。', url: 'https://ocw.mit.edu/courses/18-05-introduction-to-probability-and-statistics-spring-2022/resources/readings/', tags: ['英语', 'PDF', '概率分布', '期望', '统计推断'], featured: false, order: 60 },
    ...mathAdditions,
].map((resource) => ({ ...resource, subject: 'math' })));
