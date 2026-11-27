/**
 * 右栏招牌卡「转换 · 排版」——产品特色的门面(类比 NotebookLM 的 Audio Overview 地位)。
 * 一键转换并排版:生料全转(统一输入闸,任一失败即中止)→ 自动生成 PDF;运行中逐份进度可视化。
 * 目标页数与高级选项(场景/学科/方向/边距/开关)也收在这张卡里——右栏只有一个主入口。
 */
import type { SceneId } from '../../types';
import { useI18n } from '../../lib/i18n';
import { IconCheck, IconSparkle } from './icons';
import { useStudio } from './useStudioStore';
import { useStudioActions } from './useStudioActions';

const SCENE_OPTIONS: { value: SceneId | 'auto'; en: string; zh: string }[] = [
  { value: 'auto', en: 'Auto (recommended)', zh: '自动推荐' },
  { value: 'text-cram', en: 'Text-heavy (memorization notes)', zh: '极限文本（背诵型大文本）' },
  { value: 'formula', en: 'Math formulas (never shrink)', zh: '理科公式（公式不缩小）' },
  { value: 'code', en: 'Code-dense (no line wrapping)', zh: '代码密集（代码不折行）' },
  { value: 'visual', en: 'Mixed media (many screenshots)', zh: '图文混排（截图多）' },
  { value: 'balanced', en: 'Balanced default', zh: '均衡默认' },
];

/** 与服务端 SUBJECT_RULES 的键一致；空串 = 不声明学科 */
const SUBJECT_OPTIONS: { value: string; en: string; zh: string }[] = [
  { value: '', en: 'Unspecified', zh: '不指定' },
  { value: 'calculus', en: 'Calculus / Advanced Math', zh: '微积分/高数' },
  { value: 'os', en: 'Operating Systems', zh: '操作系统' },
  { value: 'semiconductor', en: 'Semiconductors / Circuits', zh: '半导体/电路' },
  { value: 'politics', en: 'Politics / Theory', zh: '政治/毛概/马原' },
];

export default function HeroCard() {
  const { state, dispatch } = useStudio();
  const { generate } = useStudioActions();
  const { t } = useI18n();
  const cfg = state.genConfig;
  const set = (patch: Partial<typeof cfg>) => dispatch({ type: 'set_config', patch });

  const enabled = state.sources.filter((s) => s.enabled && (s.markdown || s.raw).trim());
  const rawCount = enabled.filter((s) => s.status === 'raw').length;
  const busy = state.converting || state.generating;

  const statusLine =
    enabled.length === 0
      ? t('Add material in the left rail first', '先在左栏添加材料')
      : rawCount > 0
        ? t(
            `${enabled.length} source${enabled.length === 1 ? '' : 's'} in play · ${rawCount} raw awaiting conversion`,
            `${enabled.length} 份材料参与 · 其中 ${rawCount} 份生料待转换`
          )
        : t(
            `${enabled.length} source${enabled.length === 1 ? '' : 's'} in play · all standard Markdown`,
            `${enabled.length} 份材料参与 · 全部已是标准 Markdown`
          );

  const buttonLabel = state.converting
    ? t('Converting…', '转换中…')
    : state.generating
      ? t('Laying out…', '排版中…')
      : rawCount > 0
        ? t('Convert & Lay Out', '一键转换并排版')
        : t('Generate PDF', '生成 PDF');

  /** 进度行右侧标签。排版阶段不可能再有生料——统一输入闸保证全转完才排 */
  const rowState = (s: (typeof enabled)[number]): { icon: 'done' | 'spin' | 'wait'; label: string } => {
    if (s.status === 'converted') return { icon: 'done', label: t('Converted', '已转换') };
    if (state.convertingSourceId === s.id) return { icon: 'spin', label: t('Converting…', '转换中…') };
    return { icon: 'wait', label: t('Pending', '待转换') };
  };

  return (
    <div className="hh-hero-card">
      <div className="hh-hero-title">
        <IconSparkle />
        {t('Convert · Lay Out', '转换 · 排版')}
      </div>
      <div className="hh-hero-status">{statusLine}</div>
      <div className="hh-gen-row">
        <label>
          {t('Target pages', '目标页数')}
          <input
            type="number"
            min={1}
            max={50}
            value={cfg.targetPages}
            onChange={(e) =>
              // 清空/非法输入兜底到 1，钳在服务端校验的 1~50 区间
              set({ targetPages: Math.min(50, Math.max(1, parseInt(e.target.value) || 1)) })
            }
            style={{ marginLeft: 4 }}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || enabled.length === 0}
          title={t(
            'Raw sources are converted to standard Markdown first, then laid out; any failure aborts the run with a clear message',
            '生料先自动转换成标准 Markdown，全部就绪后排版;任一份失败会中止并提示'
          )}
          onClick={() => void generate()}
        >
          {buttonLabel}
        </button>
      </div>
      {busy && enabled.length > 0 && (
        <div className="hh-hero-progress">
          {enabled.map((s) => {
            const st = rowState(s);
            return (
              <div key={s.id} className="hh-prog-row">
                {st.icon === 'done' && <IconCheck size={12} style={{ color: 'var(--color-accent-2-600)' }} />}
                {st.icon === 'spin' && <span className="hh-spin" />}
                {st.icon === 'wait' && (
                  <span style={{ width: 12, textAlign: 'center', color: 'var(--color-neutral-500)' }}>·</span>
                )}
                <span className="hh-prog-title">{s.title}</span>
                <span className="text-muted">{st.label}</span>
              </div>
            );
          })}
          {state.generating && (
            <div className="hh-prog-row">
              <span className="hh-spin" />
              <span className="hh-prog-title">
                {t('Laying out (binary font-size search)…', '排版中（二分搜索字号）…')}
              </span>
            </div>
          )}
        </div>
      )}
      <details className="hh-advanced">
        <summary>{t('Advanced options (scene / subject / margins…)', '高级选项（场景/学科/边距…）')}</summary>
        <label>
          {t('Scene', '场景')}
          <select value={cfg.scene} onChange={(e) => set({ scene: e.target.value as SceneId | 'auto' })}>
            {SCENE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.en, o.zh)}
              </option>
            ))}
          </select>
        </label>
        <label
          title={t(
            'Declare the subject: politics allows reordering for density, operating systems protects comparison tables from shrinking',
            '声明这是什么课：政治类自动允许乱序换密度，操作系统类保护对比表不被缩小'
          )}
        >
          {t('Subject', '学科')}
          <select value={cfg.subject} onChange={(e) => set({ subject: e.target.value })}>
            {SUBJECT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.en, o.zh)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Orientation', '方向')}
          <select
            value={cfg.orientation}
            onChange={(e) => set({ orientation: e.target.value as 'portrait' | 'landscape' })}
          >
            <option value="portrait">{t('Portrait', '竖版')}</option>
            <option value="landscape">{t('Landscape', '横版')}</option>
          </select>
        </label>
        <label
          title={t(
            'Narrow margins reclaim space (6mm is roughly +7.6%), but printers may clip them',
            '窄边距白捡版面（6mm 约 +7.6%），太窄可能被打印机裁掉'
          )}
        >
          {t('Margins', '边距')}
          <select value={cfg.marginMm} onChange={(e) => set({ marginMm: Number(e.target.value) })}>
            <option value={10}>{t('Standard 10mm', '标准 10mm')}</option>
            <option value={8}>{t('Tight 8mm', '紧 8mm')}</option>
            <option value={6}>{t('Narrow 6mm', '窄 6mm')}</option>
            <option value={4}>{t('Ultra-narrow 4mm (printer dependent)', '极窄 4mm（看打印机）')}</option>
          </select>
        </label>
        <label
          title={t(
            'Numbered sections, steps and derivations become unusable once reordered; AI decides by default. Forcing source order costs 0.5–2pt of font size (same page count).',
            '编号章节、步骤、推导这类材料顺序乱了就没法查；默认由 AI 在转换材料时判定。强制保序会让字号小 0.5~2pt（页数不变）'
          )}
        >
          {t('Reading order', '阅读顺序')}
          <select
            value={cfg.strictSourceOrder === null ? 'auto' : cfg.strictSourceOrder ? 'strict' : 'free'}
            onChange={(e) =>
              set({
                strictSourceOrder:
                  e.target.value === 'auto' ? null : e.target.value === 'strict',
              })
            }
          >
            <option value="auto">{t('Follow AI decision', '跟随 AI 判断')}</option>
            <option value="strict">{t('Strict source order', '严格按原文顺序')}</option>
            <option value="free">{t('Free to reorder for layout', '可为版面调整')}</option>
          </select>
        </label>
        <label
          title={t(
            'Bullet-style material loses almost nothing when reordered, so later content can fill gaps on earlier pages; not recommended for derivations or code',
            '要点式材料顺序打乱几乎无代价，允许后面的内容填进前面页的空隙；推导/代码类不建议'
          )}
        >
          <input
            type="checkbox"
            checked={cfg.allowReorder}
            onChange={(e) => set({ allowReorder: e.target.checked })}
          />
          {t('Allow reordering for density', '允许乱序换密度')}
        </label>
        <label
          title={t(
            'After the final pass, slightly enlarge blocks above gaps (≤ +2pt) to fill them; turn off for a strictly uniform font size',
            '定稿后把空隙上方的块字号微放大（≤+2pt）填满空隙；想全文严格等字号就关掉'
          )}
        >
          <input
            type="checkbox"
            checked={cfg.stretchFill}
            onChange={(e) => set({ stretchFill: e.target.checked })}
          />
          {t('Stretch fill', '满版伸展')}
        </label>
        <label
          title={t(
            'Overlay the 24-column grid and block boxes on the PDF to inspect the layout (does not change the layout itself)',
            'PDF 上叠加 24 列网格线与块方框，用于看清排版（不改变排版本身）'
          )}
        >
          <input type="checkbox" checked={cfg.debug} onChange={(e) => set({ debug: e.target.checked })} />
          {t('Show grid', '显示网格')}
        </label>
      </details>
    </div>
  );
}
