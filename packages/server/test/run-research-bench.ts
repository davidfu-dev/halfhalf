/**
 * 联网补洞的真实基准。**门禁型**（强度定义见仓库根 TESTING.md §3，2026-07-30 由观察型升格）：
 * 词面重合率破 60% 底线即 exit 1——判据与"当次搜到什么"无关，故可当硬门禁。
 * 其余数字（耗时、采纳域名、分节产出）仍只打印供人看，无基线对账。
 * 不进 CI（要 key）。
 *
 *   HALFHALF_SEARCH_KEY=... HALFHALF_AI_* =... pnpm bench:research -- "戴维南定理 适用条件"
 *
 * 输出各阶段耗时、通过质量闸的域名、以及最终分节文档，好让人一眼看出
 * 「搜出来的东西到底好不好」——这是单测覆盖不到的那部分。
 */
import { performance } from 'node:perf_hooks';
import { runResearch, ResearchError } from '../src/engine/research-pipeline.js';
import { createSearchProvider } from '../src/engine/search-provider.js';

const query = process.argv.slice(2).find((a) => a !== '--') || process.env.HALFHALF_RESEARCH_QUERY;
if (!query) {
  console.error('用法: pnpm bench:research -- "<检索关键词>"');
  process.exit(2);
}

const provider = createSearchProvider();
if (!provider) {
  console.error('未设 HALFHALF_SEARCH_KEY —— 无法检索。');
  process.exit(2);
}

console.log(`查询词：${query}\n`);

const fullStart = performance.now();
try {
  const doc = await runResearch(query, provider, {
    onDiagnostics: ({ searched, report, grounding }) => {
      console.log('检索条数', searched, '采纳域名', report.kept.map((h) => h.domain));
      console.log('拦截', report.blockedDomains, '同源', report.duplicateDomains, '无效 URL', report.invalidUrlCount);
      console.log('词面重合率', grounding ? (grounding.rate * 100).toFixed(1) + '%' : '不可判定',
        '不可判定任务', grounding ? '0/1' : '1/1', '未命中', grounding?.unsupported ?? []);
    },
    onProgress: (p) => console.log(`   [${p.progress}%] ${p.message}`),
  });
  const fullMs = Math.round(performance.now() - fullStart);
  console.log(`\n[完整链路] ${fullMs}ms\n`);
  console.log('='.repeat(70));
  console.log(doc.markdown);
  console.log('='.repeat(70));
  console.log(`\n来源 ${doc.summary.sources?.length ?? 0} 个，正文 ${doc.summary.characterCount} 字`);
  for (const w of doc.summary.warnings) console.log(`  ⚠ ${w}`);
} catch (error) {
  if (error instanceof ResearchError) {
    console.error(`\n❌ ${error.code}: ${error.message}`);
    if (error.details) console.error('   details:', JSON.stringify(error.details));
    process.exit(1);
  }
  throw error;
}
