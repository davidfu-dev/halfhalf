import { mergeEdits, sameRevision } from '../../../../server/src/engine/document-edits';
/**
 * 居中弹窗的面板内容（精简 / 诊断 / 历史 / AI 设置 / 重点规划）——由 StudioRail 的瓦片打开。
 * 精简作用域 = 单个已转换 source（spec 已拍;组合级 range 映射是坑,二期再说）。
 */
import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api';
import { submitJsonJob, type ImportProgress, type DocumentImportSummary } from '../../lib/documentImport';
import { useI18n } from '../../lib/i18n';
import type { AiCompressResponse, AiCompressSummary, BlockSuggestion } from '../../types';
import type {
  FocusPriority,
  FocusSpec,
  MaterializeResult,
  RestructurePlan,
} from '../../types/restructure';
import { AI_DEFAULTS, AI_KEYS, byokProvider, lsGet, lsSet } from './aiConfig';
import { IconAlert, IconCheck, IconLock, IconScale } from './icons';
import { makeSource, useStudio, type Source } from './useStudioStore';

/** 能否勾选应用：非跳过、有实际改动、原子/公式安全网都过 */
function isApplicable(s: BlockSuggestion): boolean {
  return !s.skipped && s.suggested !== s.original && s.safety.atomsPreserved && s.safety.formulaClean;
}

const diffBox: React.CSSProperties = {
  margin: '4px 0 0',
  padding: 6,
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 3,
  fontFamily: 'monospace',
  fontSize: 11,
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  maxHeight: 120,
  overflow: 'auto',
};

export function CompressPanel() {
  const { state, dispatch } = useStudio();
  const { t } = useI18n();
  const candidates = state.sources.filter((s) => s.status === 'converted' && s.markdown.trim());
  const [sourceId, setSourceId] = useState(candidates[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<BlockSuggestion[]>([]);
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [summary, setSummary] = useState<AiCompressSummary | null>(null);
  const [snapshot, setSnapshot] = useState<Source | null>(null);
  const requestId = useRef(0);
  const selected = candidates.find((s) => s.id === sourceId);
  const stale = snapshot !== null && !sameRevision(selected, snapshot);

  const selectSource = (id: string) => {
    requestId.current++;
    setSourceId(id);
    setSnapshot(null);
    setBusy(false);
    setSuggestions([]);
    setAccepted({});
    setSummary(null);
    setError(null);
  };

  const run = async () => {
    const source = selected;
    if (!source) return;
    const provider = byokProvider();
    if (!provider) {
      setError(
        t(
          'AI Compress runs on your own key — enter an API key in AI Settings first.',
          'AI 精简走你自己的 key——先在「AI 设置」里填 API Key'
        )
      );
      return;
    }
    setBusy(true);
    setError(null);
    setSuggestions([]);
    setSummary(null);
    const snap = source.markdown;
    setSnapshot(source);
    const id = ++requestId.current;
    try {
      const resp = await apiFetch('/api/ai/compress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ markdown: snap, provider }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      const res = data as AiCompressResponse;
      if (id !== requestId.current) return;
      setSuggestions(res.suggestions);
      setSummary(res.summary);
      const acc: Record<string, boolean> = {};
      res.suggestions.forEach((s) => {
        acc[s.blockId] = s.safety.ok;
      });
      setAccepted(acc);
    } catch (e) {
      if (id === requestId.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  };

  /** 勾选的建议按 range 降序拼回快照（降序保证靠前偏移不被挪动），写回该 source */
  const apply = () => {
    if (!snapshot || stale) return;
    const out = mergeEdits(snapshot.markdown, suggestions.filter((s) => accepted[s.blockId] && isApplicable(s)));
    dispatch({ type: 'update_source', id: snapshot.id, expected: snapshot, patch: { markdown: out } });
    setSnapshot(null);
    setSuggestions([]);
    setAccepted({});
    setSummary(null);
  };

  const acceptedCount = suggestions.filter((s) => accepted[s.blockId] && isApplicable(s)).length;

  return (
    <div style={{ fontSize: 13 }}>
      <div className="text-muted" style={{ margin: '4px 0 8px' }}>
        {t(
          'Rewrite the prose of one source into bullet points — suggestions only; nothing is written back until you tick blocks and click Apply. Formulas, code, tables and images are left untouched.',
          '把一份材料的叙述性文字改写成要点式——只出建议，勾选后「应用」才写回。公式/代码/表格/图片不会被动。'
        )}
      </div>
      {candidates.length === 0 ? (
        <div className="hh-empty">
          {t(
            'No converted sources yet — run "Convert Raw" in the chat stream first.',
            '没有已转换的材料——先在对话流里「转换生料」。'
          )}
        </div>
      ) : (
        <>
          <select
            value={sourceId}
            onChange={(e) => selectSource(e.target.value)}
            style={{ maxWidth: '100%', marginBottom: 6 }}
          >
            {candidates.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <div>
            <button type="button" className="btn btn-primary" onClick={() => void run()} disabled={busy || !selected}>
              {busy ? t('Compressing…', 'AI 精简中…') : t('Start Compressing', '开始精简')}
            </button>
          </div>
        </>
      )}
      {error && <div className="hh-msg-err" style={{ marginTop: 6 }}>{error}</div>}
      {stale && <div role="alert">{t('Source changed. Run compression again.', '材料已更新，请重新生成精简建议。')}</div>}
      {summary && (
        <div style={{ color: '#555', margin: '8px 0 4px' }}>
          {t(
            `${summary.total} blocks · ${summary.compressed} compressible · accept-all ${summary.charsBefore}→${summary.charsAfter} chars`,
            `共 ${summary.total} 块 · 可精简 ${summary.compressed} 块 · 全接受口径 ${summary.charsBefore}→${summary.charsAfter} 字`
          )}
          <div style={{ marginTop: 4 }}>
            <button type="button" className="btn btn-primary" onClick={apply} disabled={stale || acceptedCount === 0}>
              {t(`Apply Selected (${acceptedCount} blocks)`, `应用选中（${acceptedCount} 块）`)}
            </button>
          </div>
        </div>
      )}
      {suggestions.map((s) => {
        const applicable = isApplicable(s);
        return (
          <div key={s.blockId} style={{ borderTop: '1px solid #eee', padding: '6px 0' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <input
                type="checkbox"
                disabled={!applicable}
                checked={!!accepted[s.blockId]}
                onChange={(e) => setAccepted((a) => ({ ...a, [s.blockId]: e.target.checked }))}
              />
              <b>{s.blockTitle || s.blockId}</b>
              {!s.skipped && (
                <span style={{ color: '#555' }}>
                  {s.charsBefore}→{s.charsAfter} {t('chars', '字')}
                </span>
              )}
              {s.safety.ok ? (
                <span className="hh-msg-ok"><IconCheck size={12} /></span>
              ) : (
                <span style={{ color: s.skipped ? '#64748b' : '#b45309' }}>
                  {s.skipped ? '—' : <IconAlert />} {s.safety.reason}
                </span>
              )}
            </label>
            {applicable && (
              <>
                <pre style={diffBox}>{s.original}</pre>
                <pre style={{ ...diffBox, background: '#f0fdf4' }}>{s.suggested}</pre>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function DiagnosticsPanel() {
  const { state } = useStudio();
  const { t } = useI18n();
  const r = state.lastResult;
  if (!r) {
    return (
      <div className="hh-empty">
        {t(
          'No run recorded yet — click "Generate PDF" and the engine diagnostics show up here.',
          '还没有生成记录——先「生成 PDF」，这里会展示引擎诊断。'
        )}
      </div>
    );
  }
  const d = r.diagnostics;
  return (
    <div style={{ fontSize: 12, lineHeight: 1.6 }}>
      <div>
        {t(
          `Body ≈ ${r.stats.charCount} chars · ${r.stats.displayFormulaCount + r.stats.inlineFormulaCount} formulas · ${r.stats.tableCount} tables · ${r.stats.codeBlockCount} code blocks · ${r.stats.blockCount} blocks`,
          `正文≈${r.stats.charCount}字 · 公式${r.stats.displayFormulaCount + r.stats.inlineFormulaCount} · 表格${r.stats.tableCount} · 代码块${r.stats.codeBlockCount} · 共${r.stats.blockCount}块`
        )}
      </div>
      <div>
        {t('Scene', '场景')} <b>{r.usedSceneName}</b> · {r.fontSize}pt ·{' '}
        {t(`${r.pages} pages`, `${r.pages} 页`)} ·{' '}
        {r.withinTargetPages ? t('on target ✓', '达标 ✓') : t('off target', '未达标')}
      </div>
      {(r.trace ?? []).map((e, i) => (
        <div key={i} style={{ color: e.kind === 'adjudication' ? '#7c3aed' : '#555' }}>
          {e.kind === 'hard' ? (
            <IconLock size={11} style={{ verticalAlign: '-1px' }} />
          ) : e.kind === 'adjudication' ? (
            <IconScale size={11} style={{ verticalAlign: '-1px' }} />
          ) : (
            '·'
          )}{' '}
          [{e.rule}] {e.detail}
        </div>
      ))}
      {d && (
        <>
          <div style={{ margin: '6px 0 2px' }}>
            {t('Overall fill', '总填充')} <b>{d.overallFill}%</b> ·{' '}
            {t(`elapsed ${(d.elapsedMs / 1000).toFixed(1)}s`, `耗时 ${(d.elapsedMs / 1000).toFixed(1)}s`)}
          </div>
          {d.pageFill.map((f, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 40 }}>{t(`Page ${i + 1}`, `第${i + 1}页`)}</span>
              <div style={{ flex: 1, height: 8, background: '#e2e8f0', borderRadius: 2 }}>
                <div
                  style={{
                    width: `${Math.min(f, 100)}%`,
                    height: '100%',
                    borderRadius: 2,
                    background: f > 100 ? '#dc2626' : f < 60 ? '#94a3b8' : '#3b82f6',
                  }}
                />
              </div>
              <span>{f}%</span>
            </div>
          ))}
          <div style={{ maxHeight: 240, overflow: 'auto', marginTop: 6 }}>
            <table className="hh-mini-table">
              <thead>
                <tr>
                  {[
                    t('Block', '块'),
                    t('Span', '宽'),
                    t('Page', '页'),
                    t('Scale', '缩放'),
                    t('Flags', '提示'),
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.blocks.map((b) => (
                  <tr
                    key={b.id}
                    style={{ background: b.oversized ? '#fee2e2' : b.belowMinScale ? '#fef3c7' : undefined }}
                  >
                    <td title={b.id}>{b.title}</td>
                    <td>{b.span}</td>
                    <td>{b.page ?? '—'}</td>
                    <td>{b.scale < 1 ? `×${b.scale}` : '—'}</td>
                    <td>
                      {b.oversized || b.belowMinScale ? <IconAlert /> : ''}
                      {b.stretchedPt ? `↗${b.stretchedPt}pt` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function HistoryPanel() {
  const { state } = useStudio();
  const { t } = useI18n();
  if (state.runs.length === 0) {
    return (
      <div className="hh-empty">
        {t(
          'No runs in this session yet. Change one parameter and generate again to compare row by row.',
          '本次会话还没有生成记录。改一个参数再生成，即可逐行对照。'
        )}
      </div>
    );
  }
  return (
    <div style={{ fontSize: 12 }}>
      <div className="text-muted">
        {t(
          `${state.runs.length} run${state.runs.length === 1 ? '' : 's'} in this session; change one parameter and generate again to compare row by row`,
          `本次会话共 ${state.runs.length} 次生成;改一个参数再生成即可逐行对照`
        )}
      </div>
      <div style={{ maxHeight: 400, overflow: 'auto', marginTop: 6 }}>
        <table className="hh-mini-table">
          <thead>
            <tr>
              {[
                '#',
                t('Config', '配置'),
                t('Font', '字号'),
                t('Pages', '页'),
                t('On target', '达标'),
                t('Fill', '填充'),
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.runs.map((r, i) => {
              const prev = i > 0 ? state.runs[i - 1] : null;
              const delta = prev ? Math.round((r.fontSize - prev.fontSize) * 10) / 10 : 0;
              return (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>{r.config}</td>
                  <td>
                    <b>{r.fontSize}pt</b>
                    {prev && delta !== 0 && (
                      <span style={{ color: delta > 0 ? '#15803d' : '#b91c1c', marginLeft: 3 }}>
                        {delta > 0 ? `▲+${delta}` : `▼${delta}`}
                      </span>
                    )}
                  </td>
                  <td>{r.pages}</td>
                  <td>{r.ok ? '✓' : '✗'}</td>
                  <td>{r.fill !== null ? `${r.fill}%` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface ProviderPreset {
  id: string;
  name: string;
  endpoint: string;
  defaultModel: string;
  keyUrl: string;
}

export function AiSettingsPanel() {
  const { t } = useI18n();
  // localStorage key 与旧界面共享——两边填一次就都能用；key 只存本地浏览器
  const [endpoint, setEndpoint] = useState(() => lsGet(AI_KEYS.endpoint, AI_DEFAULTS.endpoint));
  const [model, setModel] = useState(() => lsGet(AI_KEYS.model, AI_DEFAULTS.model));
  const [key, setKey] = useState(() => lsGet(AI_KEYS.key));
  const [presets, setPresets] = useState<ProviderPreset[]>([]);

  // 服务商预设（GET /api/ai/providers,与服务端 BYOK 白名单同源）:选中即填端点+模型,key 自己填
  useEffect(() => {
    apiFetch('/api/ai/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.providers) setPresets(d.providers as ProviderPreset[]);
      })
      .catch(() => {});
  }, []);

  const currentPreset = presets.find((p) => p.endpoint === endpoint);

  const applyPreset = (id: string) => {
    const preset = presets.find((p) => p.id === id);
    if (!preset) return;
    setEndpoint(preset.endpoint);
    setModel(preset.defaultModel);
    lsSet(AI_KEYS.endpoint, preset.endpoint);
    lsSet(AI_KEYS.model, preset.defaultModel);
  };

  return (
    <div style={{ fontSize: 13 }}>
      <div className="text-muted" style={{ margin: '4px 0 8px' }}>
        {t(
          'AI features are BYOK: enter your own API key to use them. The key stays in this browser and is forwarded in memory per request.',
          'AI 功能走 BYOK：填入你自己的 API key 才能使用。key 只存在本浏览器，请求时才经后端内存转发。'
        )}
      </div>
      <div className="hh-byok-notice" role="note">
        <IconLock size={13} style={{ verticalAlign: '-2px', marginRight: 6 }} />
        {t(
          'Your API key is stored locally in your browser and forwarded in-memory per request. Never persisted or logged on the server.',
          '你的 API key 只保存在本浏览器，请求时在内存中转发。服务器不会持久化，也不会记录日志。'
        )}
      </div>
      {presets.length > 0 && (
        <div className="field">
          <label>{t('Provider (fills endpoint and default model)', '服务商（选中自动填端点和默认模型）')}</label>
          <select
            className="input"
            value={currentPreset?.id ?? ''}
            onChange={(e) => applyPreset(e.target.value)}
          >
            <option value="">{t('Custom endpoint…', '自定义端点…')}</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {currentPreset && (
            <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>
              {t('No key yet?', '还没有 key？')}
              <a href={currentPreset.keyUrl} target="_blank" rel="noreferrer">
                {t(`Get one from ${currentPreset.name} →`, `去 ${currentPreset.name} 申请 →`)}
              </a>
            </div>
          )}
        </div>
      )}
      <div className="field">
        <label>{t('Endpoint (OpenAI-compatible /chat/completions)', '端点（OpenAI 兼容 /chat/completions）')}</label>
        <input type="text" className="input" value={endpoint} placeholder={AI_DEFAULTS.endpoint}
          onChange={(e) => { setEndpoint(e.target.value); lsSet(AI_KEYS.endpoint, e.target.value); }} />
      </div>
      <div className="field">
        <label>{t('Model', '模型')}</label>
        <input type="text" className="input" value={model} placeholder={AI_DEFAULTS.model}
          onChange={(e) => { setModel(e.target.value); lsSet(AI_KEYS.model, e.target.value); }} />
      </div>
      <div className="field">
        <label>{t('API Key', 'API Key')}</label>
        <input type="password" className="input" value={key} placeholder="sk-..."
          onChange={(e) => { setKey(e.target.value); lsSet(AI_KEYS.key, e.target.value); }} />
      </div>
    </div>
  );
}

// ---------- 重点规划（重构计划 → 确认后应用 → 可撤销） ----------

function splitTopics(value: string): string[] {
  return value
    .split(/[,;\n，；]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
}

const PRIORITY_LABEL: Record<FocusPriority, { en: string; zh: string }> = {
  must: { en: 'Must keep', zh: '必留' },
  key: { en: 'Key', zh: '重点' },
  supporting: { en: 'Supporting', zh: '辅助' },
  omit: { en: 'Omit', zh: '忽略' },
};

/**
 * 只对带 KnowledgeIR 的材料可用（目前 = PDF 导入）。
 * 先出可审计计划、由用户确认后才应用，应用后保留撤销——不自动改用户的材料。
 */
export function FocusPanel() {
  const { state, dispatch } = useStudio();
  const { t } = useI18n();
  const planned = state.sources.find((s) => s.knowledge && s.enabled) ?? null;

  const [goal, setGoal] = useState('');
  const [keyTopics, setKeyTopics] = useState('');
  const [omitTopics, setOmitTopics] = useState('');
  const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<{ source: Source; plan: RestructurePlan } | null>(null);
  const [undoState, setUndoState] = useState<{ source: Source; before: string } | null>(null);
  const plan = proposal && sameRevision(planned ?? undefined, proposal.source) ? proposal.plan : null;
  const before = undoState && sameRevision(planned ?? undefined, undoState.source) ? undoState.before : null;
  const active = useRef(planned);
  useEffect(() => {
    active.current = planned;
    return () => { active.current = null; };
  }, [planned]);

  if (!planned?.knowledge) {
    return (
      <div className="hh-empty">
        {t(
          'No source with page anchors yet. Import a PDF and this panel can build a reviewable restructure plan from "must keep / want to drop". Pasted text and web fetches do not produce knowledge nodes yet.',
          '还没有带来源锚点的材料。导入一份 PDF 后，这里可以按「必须保留 / 希望忽略」生成可核对的重构计划。粘贴文本和网页抓取暂不产出知识节点。'
        )}
      </div>
    );
  }

  // 统一输入闸:重构算子是确定性的保留/剔除,不能把未经 AI 转换的生料漂白成 converted
  if (planned.status === 'raw') {
    return (
      <div className="hh-empty">
        {t(
          `"${planned.title}" is still raw — convert it to standard Markdown in the chat stream first, then plan the focus.`,
          `《${planned.title}》还是生料——先在对话流里转换成标准 Markdown，再来做重点规划。`
        )}
      </div>
    );
  }

  const document = planned.knowledge;
  const sourceMarkdown = planned.markdown;

  const generatePlan = async () => {
    const mustQueries = splitTopics(keyTopics);
    const omitQueries = splitTopics(omitTopics);
    if (!goal.trim() && mustQueries.length === 0) {
      setError(t('Describe how you will use this material, or name at least one key topic.', '请先写明使用目的，或至少一个重点。'));
      return;
    }
    setBusy(true);
    setError(null);
    setUndoState(null);
    setProposal(null);
    try {
      const focus: FocusSpec = {
        goal: goal.trim(),
        targetPages: state.genConfig.targetPages,
        minFontPt: 8,
        defaultExplanationDepth: 'brief',
        topics: [
          ...mustQueries.map((query) => ({
            query,
            priority: 'must' as const,
            explanationDepth: 'deep' as const,
          })),
          ...omitQueries.map((query) => ({
            query,
            priority: 'omit' as const,
            explanationDepth: 'none' as const,
          })),
        ],
      };
      const resp = await apiFetch('/api/restructure/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document, focus }),
      });
      const data = (await resp.json()) as RestructurePlan | { error?: string };
      if (!resp.ok || !('decisions' in data)) {
        throw new Error(('error' in data && data.error) || `HTTP ${resp.status}`);
      }
      setProposal({ source: planned, plan: data });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const applyPlan = async () => {
    if (!plan) return;
    setApplying(true);
    setError(null);
    try {
      const snapshot = sourceMarkdown;
      const resp = await apiFetch('/api/restructure/materialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document, plan, sourceMarkdown: snapshot }),
      });
      const data = (await resp.json()) as MaterializeResult | { error?: string };
      if (!resp.ok || !('markdown' in data)) {
        throw new Error(('error' in data && data.error) || `HTTP ${resp.status}`);
      }
      if (active.current !== planned) {
        setError(t('Source changed. Generate a new plan.', '材料已更新，请重新规划。'));
        return;
      }
      setProposal(null);
      setUndoState({
        source: { ...planned, markdown: data.markdown, revision: (planned.revision ?? 0) + 1 },
        before: snapshot,
      });
      dispatch({ type: 'update_source', id: planned.id, expected: planned, patch: { markdown: data.markdown } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  const undo = () => {
    if (before === null) return;
    dispatch({ type: 'update_source', id: planned.id, expected: planned, patch: { markdown: before } });
    setUndoState(null);
  };

  const preview = plan?.decisions.filter((d) => d.priority !== 'supporting').slice(0, 40) ?? [];

  return (
    <div className="hh-focus">
      <div className="text-muted hh-focus-stat">
        {planned.title} ·{' '}
        {t(
          `${document.nodes.length} knowledge nodes / ${document.pageCount ?? 0} pages`,
          `${document.nodes.length} 个知识节点 / ${document.pageCount ?? 0} 页`
        )}
        {document.quality?.hybridPageCount
          ? t(
              ` · ${document.quality.hybridPageCount} pages need hybrid formula recognition`,
              ` · ${document.quality.hybridPageCount} 页需混合公式识别`
            )
          : ''}
      </div>

      <label className="hh-focus-field">
        <span>{t('How will you use this material?', '你想怎么使用这份资料？')}</span>
        <textarea
          rows={2}
          value={goal}
          placeholder={t(
            'e.g. exam review: explain the physical meaning of boundary conditions; keep only the method for worked examples',
            '例：考前复习，重点说明边界条件的物理意义，例题只留方法'
          )}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <label className="hh-focus-field">
        <span>{t('Must keep / explain in depth', '必须保留 / 重点说明')}</span>
        <input
          value={keyTopics}
          placeholder={t('e.g. Maxwell equations, boundary conditions', '例：麦克斯韦方程，边界条件')}
          onChange={(e) => setKeyTopics(e.target.value)}
        />
      </label>
      <label className="hh-focus-field">
        <span>{t('Want to drop', '希望忽略')}</span>
        <input
          value={omitTopics}
          placeholder={t('e.g. instructor info, repeated derivations', '例：教师信息，重复推导')}
          onChange={(e) => setOmitTopics(e.target.value)}
        />
      </label>

      <div className="hh-focus-actions">
        <button type="button" className="btn btn-primary" disabled={busy || applying} onClick={() => void generatePlan()}>
          {busy ? t('Analyzing focus…', '正在分析重点…') : t('Generate Plan', '生成重构计划')}
        </button>
        {proposal && !plan && <span role="alert">{t("Source changed. Generate a new plan.", "材料已更新，请重新规划。")}</span>}
        {plan && (
          <button type="button" className="btn" disabled={applying} onClick={() => void applyPlan()}>
            {applying ? t('Applying…', '正在应用…') : t('Apply This Plan', '应用这份计划')}
          </button>
        )}
        {before !== null && (
          <button type="button" className="btn" onClick={undo}>
            {t('Undo This Restructure', '撤销本次重构')}
          </button>
        )}
      </div>

      {error && <div className="hh-msg-err">{error}</div>}

      {plan && (
        <>
          <div className="hh-focus-summary">
            {(['must', 'key', 'supporting', 'omit'] as FocusPriority[]).map((p) => (
              <span key={p}>
                {t(PRIORITY_LABEL[p].en, PRIORITY_LABEL[p].zh)}
                <b>
                  {p === 'must'
                    ? plan.summary.mustKeep
                    : p === 'key'
                      ? plan.summary.key
                      : p === 'supporting'
                        ? plan.summary.supporting
                        : plan.summary.omitted}
                </b>
              </span>
            ))}
            <span>
              {t('Visual fallbacks', '原图兜底')}
              <b>{plan.summary.visualFallbacks}</b>
            </span>
          </div>
          {plan.warnings.length > 0 && (
            <div className="text-muted hh-focus-warnings">
              {plan.warnings.map((w, i) => (
                <div key={i}>· {w}</div>
              ))}
            </div>
          )}
          <div className="hh-focus-preview">
            {preview.map((d) => (
              <div key={d.nodeId} className={`hh-focus-row is-${d.priority}`}>
                <span className="hh-focus-tag">{t(PRIORITY_LABEL[d.priority].en, PRIORITY_LABEL[d.priority].zh)}</span>
                <span className="hh-focus-reason" title={d.reason}>
                  {d.reason}
                </span>
                <span className="text-muted hh-focus-anchor">
                  {d.sourceAnchors[0]?.page
                    ? t(`Page ${d.sourceAnchors[0].page}`, `第 ${d.sourceAnchors[0].page} 页`)
                    : '—'}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------- 联网补洞 ----------

/**
 * 给已有材料的缺口找网上解释。产出是一张候选卡（默认不参与排版），
 * 用户看过、可删节后才勾选启用——网上内容不等于本课口径。
 */
export function ResearchPanel() {
  const { state, dispatch } = useStudio();
  const { t } = useI18n();
  const withKnowledge = state.sources.filter((s) => s.knowledge);

  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [evidence, setEvidence] = useState<DocumentImportSummary | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  /** 从知识节点取文字填进查询框——搜什么始终对用户可见可改 */
  const useNode = (text: string) => {
    setQuery(text.slice(0, 60));
    setError(null);
  };

  const run = async () => {
    const trimmed = query.trim();
    if (!trimmed || busy) return;
    const provider = byokProvider();
    if (!provider) {
      setError(t('Web Research needs your AI key in AI Settings and a server search service.', '联网检索需要在「AI 设置」填写你的 AI key，且服务器须配置搜索服务。'));
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    setEvidence(null);
    setDone(null);
    setProgress({ progress: 0, stage: 'queued', message: t('Search submitted', '已提交检索') });

    const outcome = await submitJsonJob(
      '/api/research/jobs',
      { query: trimmed, provider },
      { signal: controller.signal, onProgress: setProgress }
    );

    setBusy(false);
    setProgress(null);
    abortRef.current = null;

    if (!outcome.ok) {
      if (!outcome.cancelled) setError(outcome.error);
      return;
    }
    setEvidence(outcome.summary);
    const sourceCount = outcome.summary.sources?.length ?? 0;
    dispatch({
      type: 'add_source',
      source: {
        ...makeSource({
          kind: 'url',
          raw: outcome.markdown,
          markdown: outcome.markdown,
          status: 'converted',
          title: t(`Research: ${trimmed.slice(0, 30)}`, `检索：${trimmed.slice(0, 30)}`),
          importSummary: t(
            `Web research · ${sourceCount} sources`,
            `网络检索 · ${sourceCount} 个来源`
          ),
        }),
        // 默认不参与排版：必须看过、勾选才进 PDF
        enabled: false,
      },
    });
    setDone(
      t(
        `Candidate source created with ${sourceCount} sources. It is excluded from layout by default — review it in the left rail and check it to enable.`,
        `已生成候选材料，采纳 ${sourceCount} 个来源。它默认不参与排版——请在左栏审阅后勾选启用。`
      )
    );
  };

  return (
    <div className="hh-focus">
      <div className="text-muted hh-focus-stat">
        {t(
          'Find online explanations for topics the material does not cover. Results do not enter layout automatically — review and check them first.',
          '给材料里没展开的知识点找网上解释。结果不会自动进入排版，需要你审阅后勾选。'
        )}
      </div>

      {withKnowledge.length > 0 && (
        <div className="hh-research-nodes">
          <span className="text-muted">
            {t(
              'Pick a gap from the material (click to fill the query below, editable):',
              '从材料里挑一个缺口（点一下填进下面的输入框，可改）：'
            )}
          </span>
          <div className="hh-research-node-list">
            {withKnowledge
              .flatMap((s) => (s.knowledge?.nodes ?? []).slice(0, 60))
              .filter((n) => n.text && n.text.length > 3)
              .slice(0, 40)
              .map((node) => (
                <button key={node.id} type="button" onClick={() => useNode(node.text)}>
                  {node.text.slice(0, 24)}
                </button>
              ))}
          </div>
        </div>
      )}

      <label className="hh-focus-field">
        <span>{t('What to search', '检索什么')}</span>
        <input
          value={query}
          placeholder={t('e.g. Thevenin theorem applicability conditions', '例：戴维南定理 适用条件')}
          disabled={busy}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run();
          }}
        />
      </label>

      <div className="hh-focus-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !query.trim()}
          onClick={() => void run()}
        >
          {busy ? t('Searching…', '检索中…') : t('Start Search', '开始检索')}
        </button>
        {busy && (
          <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
            {t('Cancel', '取消')}
          </button>
        )}
      </div>

      {progress && (
        <div className="hh-upload-progress">
          <div className="hh-upload-line">
            <span className="text-muted">{progress.message}</span>
          </div>
          <span className="hh-upload-bar">
            <i style={{ width: `${progress.progress}%` }} />
          </span>
        </div>
      )}

      {error && <div className="hh-msg-err">{error}</div>}
      {done && <div className="hh-msg-ok">{done}</div>}
      {evidence && <section>
        {evidence.warnings.map((warning) => <p key={warning}>{warning}</p>)}
        {evidence.sources?.map((source) => (
          <details key={source.url}>
            <summary>{source.domain} · {t('Check evidence', '核对引文')}</summary>
            <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || source.domain}</a>
            {source.claims?.map(({ text, quote }, i) => (
              <div key={i}><strong>{text}</strong><blockquote>{quote}</blockquote></div>
            ))}
          </details>
        ))}
      </section>}
    </div>
  );
}
