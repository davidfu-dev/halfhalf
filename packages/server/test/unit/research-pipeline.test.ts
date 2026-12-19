import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assembleResearchMarkdown,
  buildSummaryPrompt,
  ResearchError,
  runResearch,
} from '../../src/engine/research-pipeline.js';
import { mapZhipuResults, SearchError } from '../../src/engine/search-provider.js';
import type { ImportedDocument, SearchHit } from '../../src/types/index.js';
import type { SearchProvider } from '../../src/engine/search-provider.js';

function hit(url: string, snippet = '一段解释', title = '标题'): SearchHit {
  return { title, snippet, url, domain: new URL(url).hostname };
}

function stubProvider(hits: SearchHit[] | (() => never)): SearchProvider {
  return {
    id: 'stub',
    async search() {
      if (typeof hits === 'function') hits();
      return hits as SearchHit[];
    },
  };
}

/** 记录模型有没有被调用——防静默退化那条回归锁靠它 */
function stubProviderConfig() {
  return { endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'x' };
}

test('映射：没有 link 的结果被丢弃（溯源是硬要求）', () => {
  const mapped = mapZhipuResults({
    search_result: [
      { title: 'a', content: '正文', link: 'https://good.com/1' },
      { title: 'b', content: '正文' },
      { title: 'c', content: '正文', link: 'not-a-url' },
      { title: 'd', content: '', link: 'https://empty.com/1' },
    ],
  });
  assert.equal(mapped.length, 1);
  assert.equal(mapped[0].domain, 'good.com');
});

test('映射：响应形状不对时返回空数组而不是抛', () => {
  assert.deepEqual(mapZhipuResults({}), []);
  assert.deepEqual(mapZhipuResults(null), []);
  assert.deepEqual(mapZhipuResults({ search_result: 'nope' }), []);
});

test('提示词把「不要补充片段之外的知识」写死，并逐源分块', () => {
  const prompt = buildSummaryPrompt('高斯定律', [
    hit('https://a.com/1', '片段一'),
    hit('https://b.com/2', '片段二'),
  ]);
  assert.match(prompt, /不要补充片段之外的任何知识/);
  assert.match(prompt, /【来源 1】a\.com/);
  assert.match(prompt, /【来源 2】b\.com/);
  assert.match(prompt, /截断处不要脑补续写/);
});

test('组装：正文不印 URL 清单——小抄版面寸土寸金，考场也点不开链接', () => {
  const md = assembleResearchMarkdown('高斯定律', '### 来自 a.com\n- 要点', [
    hit('https://a.com/1'),
    hit('https://b.com/2'),
  ]);
  assert.match(md, /非教材口径/, '安全提示必须留着');
  assert.match(md, /### 来自 a\.com/, '分节标题里的域名归属仍在');
  assert.equal(md.includes('https://a.com/1'), false, 'URL 不进正文');
  assert.equal(md.includes('### 来源'), false, '来源清单块不进正文');
});

test('溯源不丢：完整来源仍在 summary.sources 里，供界面展示回查', async () => {
  const quote = '闭合曲面的电通量';
  const produced = await runResearch('高斯定律', stubProvider([hit('https://zhuanlan.zhihu.com/p/1', quote)]), {
    summarize: async () => cited(quote, quote),
  });
  assert.equal(produced.summary.sources?.[0].claims?.[0].quote, quote);
  assert.deepEqual(
    produced.summary.sources?.map((source) => source.domain),
    ['zhuanlan.zhihu.com']
  );
});

test('回归锁：搜索返回 0 条时报错，且绝不调用总结模型', async () => {
  let summarizerCalled = false;
  const previous = process.env.HALFHALF_AI_ENDPOINT;
  process.env.HALFHALF_AI_ENDPOINT = 'https://open.bigmodel.cn/x';
  try {
    await assert.rejects(
      () =>
        runResearch('查不到的词', stubProvider([]), {
          provider: new Proxy(stubProviderConfig(), {
            get(target, key) {
              summarizerCalled = true;
              return Reflect.get(target, key);
            },
          }),
        }),
      (error: unknown) =>
        error instanceof ResearchError && error.code === 'RESEARCH_NO_RESULTS'
    );
    assert.equal(summarizerCalled, false, '没搜到就必须报错，不能退化成让模型凭记忆编');
  } finally {
    if (previous === undefined) delete process.env.HALFHALF_AI_ENDPOINT;
    else process.env.HALFHALF_AI_ENDPOINT = previous;
  }
});

test('全部被质量闸挡下时，错误里要带上被挡的域名——区别于「没搜到」', async () => {
  await assert.rejects(
    () =>
      runResearch('电路', stubProvider([hit('https://wenwen.sogou.com/q/1')]), {
        provider: stubProviderConfig(),
      }),
    (error: unknown) => {
      assert.ok(error instanceof ResearchError);
      assert.equal(error.code, 'RESEARCH_ALL_FILTERED');
      assert.deepEqual(error.details?.blockedDomains, ['wenwen.sogou.com']);
      return true;
    }
  );
});

test('空查询词直接拒绝', async () => {
  await assert.rejects(
    () => runResearch('   ', stubProvider([hit('https://a.com/1')])),
    (error: unknown) => error instanceof ResearchError && error.code === 'RESEARCH_EMPTY_QUERY'
  );
});

test('搜索源报错时映射成 ResearchError 并保留状态码', async () => {
  await assert.rejects(
    () =>
      runResearch(
        '电路',
        stubProvider(() => {
          throw new SearchError('SEARCH_REJECTED', '鉴权失败', 501);
        })
      ),
    (error: unknown) => {
      assert.ok(error instanceof ResearchError);
      assert.equal(error.code, 'SEARCH_REJECTED');
      assert.equal(error.status, 501, '配置问题不该被当成「搜不到」');
      return true;
    }
  );
});

test('research job errors redact upstream keys before they reach job history', async () => {
  const secret = 'sk-abcdefghijklmnop';
  const searchError = await runResearch(
    '电路',
    stubProvider(() => { throw new SearchError('SEARCH_REJECTED', `Bearer ${secret}`, 501); })
  ).catch((error: unknown) => error);
  assert.ok(searchError instanceof ResearchError);
  assert.doesNotMatch(searchError.message, /abcdefghijklmnop/);

  const summaryError = await runResearch('银行家算法', stubProvider(GROUNDED_HITS), {
    summarize: async () => { throw new Error(`upstream echoed ${secret}`); },
  }).catch((error: unknown) => error);
  assert.ok(summaryError instanceof ResearchError);
  assert.doesNotMatch(summaryError.message, /abcdefghijklmnop/);
});

test('取消：signal 已中断时立刻抛 AbortError，不发起搜索', async () => {
  const controller = new AbortController();
  controller.abort();
  let searched = false;
  const provider: SearchProvider = {
    id: 'stub',
    async search() {
      searched = true;
      return [hit('https://a.com/1')];
    },
  };
  await assert.rejects(
    () => runResearch('电路', provider, { signal: controller.signal }),
    (error: unknown) => error instanceof Error && error.name === 'AbortError'
  );
  assert.equal(searched, false);
});

/**
 * 接地检测（2026-07-30 立，② 环节此前唯一没有 pass/fail 判据的地方）。
 *
 * 要防的是规格红线：「搜索不可用 → 明确报错，绝不退化成模型凭记忆生成」。
 * 原有四段 throw 只保证"搜索失败时不调总结模型"，**没有任何判据检查产出本身是否接地**。
 *
 * 阈值 60% 的来历：实测 7 个查询（含冷门、符号密集、短查询）接地率全部 100%，
 * 交叉负对照（A 的总结 × B 的证据池）只有 0~15%。详见 RULES.md §4.17。
 */
function cited(text: string, quote = GROUNDED_HITS[0].snippet, sourceId = 1) {
  return JSON.stringify({ claims: [{ text, quote, sourceId }] });
}

const GROUNDED_HITS = [
  hit('https://blog.csdn.net/a/1', '银行家算法由 Dijkstra 于 1965 年提出，数据结构包括 Available、Max、Allocation、Need 四个矩阵。', '银行家算法'),
];

test('接地检测：总结用了检索内容 → 放行,零警告', async () => {
  const doc = (await runResearch('银行家算法', stubProvider(GROUNDED_HITS), {
    provider: stubProviderConfig(),
    summarize: async () =>
      cited('银行家算法由 Dijkstra 于 1965 年提出，数据结构 Available、Max、Allocation、Need'),
  })) as ImportedDocument;
  assert.ok(!doc.summary.warnings?.some((w) => /找不到依据/.test(w)), '全接地时不该报未接地');
});

test('接地检测：总结与检索内容对不上 → 明确报错,且带上来源', async () => {
  const err = await runResearch('银行家算法', stubProvider(GROUNDED_HITS), {
    provider: stubProviderConfig(),
    // 全是片段里没有的内容:典型的"模型凭记忆生成"
    summarize: async () =>
      cited('Lamport PAXOS RAFT ZOOKEEPER ETCD CONSENSUS PROTOCOL'),
  }).catch((e: unknown) => e);
  assert.ok(err instanceof ResearchError, '必须抛 ResearchError');
  assert.equal(err.code, 'RESEARCH_NOT_GROUNDED');
  assert.match(err.message, /凭记忆生成/);
  assert.ok(
    (err.details?.sources as { domain: string }[] | undefined)?.length,
    '报错也要交出搜到的来源,用户至少能自己点开看'
  );
});

test('接地检测:部分未接地 → 放行但逐个点名,让用户能核', async () => {
  const doc = (await runResearch('银行家算法', stubProvider(GROUNDED_HITS), {
    provider: stubProviderConfig(),
    // 多数接地,夹一个片段里没有的术语
    summarize: async () =>
      cited('Dijkstra 1965 Available Max Allocation Need Revision'),
  })) as ImportedDocument;
  const warn = doc.summary.warnings?.find((w) => /找不到依据/.test(w));
  assert.ok(warn, '未接地内容必须点名');
  assert.match(warn, /REVISION/);
});

test('接地检测的口径:域名与 LaTeX 不算幻觉,token 不足 5 个不判', async () => {
  const { groundingRate } = await import('../../src/engine/research-pipeline.js');
  // 域名是提示词给过模型的,总结里的「### 来自 <域名>」不该被判未接地
  const g1 = groundingRate(
    '### 来自 blog.csdn.net\n公式 $\\frac{a}{b}$、$\\Delta$ 与 Available、Allocation、1965、Dijkstra',
    GROUNDED_HITS
  );
  assert.equal(g1?.rate, 1, `域名/LaTeX 不该算未接地,未接地项:${g1?.unsupported.join('、')}`);
  // 可验证 token 太少时不作判断——小样本上的比率没有意义
  assert.equal(groundingRate('### 来自 x\n- 很短', GROUNDED_HITS), null);
});

test('检索一次，评测只使用模型可见的前 1200 字，不计查询词', async () => {
  let calls = 0;
  let scored = false;
  const quote = 'Alpha Bravo Gamma Delta Echo';
  const doc = await runResearch('IgnoredQuery', {
    id: 'stub',
    async search() {
      calls++;
      return [hit('https://a.cn', quote.padEnd(1200, '甲') + 'Truncated')];
    },
  }, {
    summarize: async (prompt) => {
      assert.doesNotMatch(prompt, /Truncated/);
      return cited(quote + ' Truncated', quote);
    },
    onDiagnostics: ({ grounding }) => {
      scored = true;
      assert.deepEqual(grounding?.unsupported, ['TRUNCATED']);
    },
  });
  assert.equal(calls, 1);
  assert.ok(scored);
  assert.match(doc.markdown, /IgnoredQuery/);
});

test('证据检查拒绝错源、伪造引文、数字单位变化和中文反转', async () => {
  const quote = '电流与电阻成反比，电压为12V，此规则不适用。';
  const provider = stubProvider([hit('https://a.cn', quote)]);
  for (const response of [
    cited('结论', quote, 2), cited('结论', '完全不存在的引文'),
    cited('电流与电阻成正比', quote), cited('电压为12A', quote),
    cited('电压为21V', quote), cited('此规则适用', quote), '无来源摘要', '{"claims":[]}',
  ]) {
    await assert.rejects(runResearch('电路', provider, { summarize: async () => response }),
      { code: 'RESEARCH_INVALID_EVIDENCE' });
  }
  const doc = await runResearch('电路', provider, { summarize: async () => cited('电流与电阻成反比', quote) });
  assert.ok(doc.summary.warnings.some((w) => w.includes('无法计算')));
});

test('取消检索中正在等待的真实 chatComplete 调用会中断 fetch', async (ctx) => {
  const controller = new AbortController();
  let cancelled = false;
  ctx.mock.method(globalThis, 'fetch', (_url: URL, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener('abort', () => {
      cancelled = true;
      reject(init.signal!.reason);
    });
    controller.abort();
  }));
  await assert.rejects(runResearch('检索', stubProvider(GROUNDED_HITS), {
    provider: stubProviderConfig(), signal: controller.signal,
  }), { name: 'AbortError' });
  assert.ok(cancelled);
});
