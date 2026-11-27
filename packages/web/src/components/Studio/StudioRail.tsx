/**
 * 右栏 成果/功能：生成主卡常驻 + 2×2 功能瓦片（赤陶/沙绿交替,点开为居中弹窗——
 * Organic 弹窗语言,二级内容不再挤压一级内容）+ dev 测试材料卡（沙绿标注）。
 */
import { useEffect, useState } from 'react';
import { apiFetch } from '../../api';
import type { FixtureInfo } from '../../types';
import { useI18n } from '../../lib/i18n';
import HeroCard from './HeroCard';
import Modal from './Modal';
import {
  IconChevron,
  IconChat,
  IconGear,
  IconGrid,
  IconHistory,
  IconSliders,
  IconSparkle,
} from './icons';
import {
  AiSettingsPanel,
  CompressPanel,
  DiagnosticsPanel,
  FocusPanel,
  HistoryPanel,
  ResearchPanel,
} from './panels';
import { makeSource, useStudio, type StudioModal } from './useStudioStore';

/** 瓦片语言逐字取自设计稿:线稿图标在上、粗体标题 + 40% 透明 chevron 在下,
 *  neutral/沙绿底交替,无说明文字、无 emoji(logo 设计语言)。
 *  byok = 该功能使用或配置用户自己的 API key（BYOK 徽章）。 */
const TILES: {
  modal: Exclude<StudioModal, null>;
  icon: typeof IconSparkle;
  en: string;
  zh: string;
  hintEn: string;
  hintZh: string;
  byok?: boolean;
}[] = [
  {
    modal: 'focus',
    icon: IconSliders,
    en: 'Focus Plan',
    zh: '重点规划',
    hintEn: 'Plan what to keep or drop, then apply',
    hintZh: '必留/忽略出计划,确认后应用',
  },
  {
    modal: 'research',
    icon: IconChat,
    en: 'Web Research',
    zh: '联网补洞',
    hintEn: 'Find online explanations for gaps, enable after review',
    hintZh: '给缺口找网上解释,审阅后启用',
    byok: true,
  },
  {
    modal: 'compress',
    icon: IconSparkle,
    en: 'AI Compress',
    zh: 'AI 精简',
    hintEn: 'Prose to bullets, pick suggestions block by block',
    hintZh: '叙述改要点,逐块勾选建议',
    byok: true,
  },
  {
    modal: 'diagnostics',
    icon: IconGrid,
    en: 'Diagnostics',
    zh: '诊断报告',
    hintEn: 'Engine details of the latest run',
    hintZh: '最近一次生成的引擎细节',
  },
  {
    modal: 'history',
    icon: IconHistory,
    en: 'Run History',
    zh: '会话历史',
    hintEn: 'Compare configs, one row per run',
    hintZh: '改参对照,每次生成一行',
  },
  {
    modal: 'settings',
    icon: IconGear,
    en: 'AI Settings',
    zh: 'AI 设置',
    hintEn: 'Provider / model / API key',
    hintZh: '服务商 / 模型 / API Key',
    byok: true,
  },
];

const MODAL_META: Record<
  Exclude<StudioModal, null>,
  { en: string; zh: string; width: number }
> = {
  focus: { en: 'Focus Plan', zh: '重点规划', width: 760 },
  research: { en: 'Web Research', zh: '联网补洞', width: 720 },
  compress: { en: 'AI Compress', zh: 'AI 精简', width: 860 },
  diagnostics: { en: 'Diagnostics', zh: '诊断报告', width: 760 },
  history: { en: 'Run History', zh: '会话历史', width: 700 },
  settings: { en: 'AI Settings', zh: 'AI 设置', width: 560 },
};

/** dev 环境的测试材料速载（生产环境接口 404，整卡自动隐藏） */
function FixturesCard() {
  const { dispatch } = useStudio();
  const { t } = useI18n();
  const [fixtures, setFixtures] = useState<FixtureInfo[]>([]);
  const [sel, setSel] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/fixtures')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.fixtures) setFixtures(d.fixtures as FixtureInfo[]);
      })
      .catch(() => {});
  }, []);

  if (fixtures.length === 0) return null;

  const load = async () => {
    if (!sel) return;
    try {
      const r = await apiFetch(`/api/fixtures/${encodeURIComponent(sel)}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      const md = d.markdown as string;
      // fixture 已是标准 Markdown：直接算已转换,免 AI
      dispatch({
        type: 'add_source',
        source: makeSource({ kind: 'paste', raw: md, markdown: md, status: 'converted', title: sel }),
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="hh-fixtures-card">
      <b style={{ fontSize: 13 }}>{t('Test fixtures', '测试材料')}</b>
      <div className="text-muted" style={{ fontSize: 11 }}>
        {t('packages/server/test/fixtures (dev only)', 'packages/server/test/fixtures（仅开发环境）')}
      </div>
      <div className="hh-gen-row">
        <select value={sel} onChange={(e) => setSel(e.target.value)}>
          <option value="">{t('Choose a fixture…', '选择 fixture…')}</option>
          {fixtures.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name} ({f.sizeKb}KB)
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-secondary" onClick={() => void load()} disabled={!sel}>
          {t('Add as Source', '添加为材料')}
        </button>
      </div>
      {error && <div className="hh-msg-err">{error}</div>}
    </div>
  );
}

export default function StudioRail() {
  const { state, dispatch } = useStudio();
  const { t } = useI18n();
  const open = state.modal;

  return (
    <div className="studio-col is-right">
      <div className="studio-col-head">Studio</div>
      <div className="studio-col-body">
        <HeroCard />
        <div className="hh-tiles">
          {TILES.map((tile) => {
            const TileIcon = tile.icon;
            return (
              <button
                key={tile.modal}
                type="button"
                className="hh-tile"
                title={t(tile.hintEn, tile.hintZh)}
                onClick={() => dispatch({ type: 'set_modal', modal: tile.modal })}
              >
                <span className="hh-tile-icon">
                  <TileIcon />
                </span>
                <span className="hh-tile-row">
                  <b>{t(tile.en, tile.zh)}</b>
                  {tile.byok && (
                    <span
                      className="hh-byok-badge"
                      title={t(
                        tile.modal === 'research'
                          ? 'Uses your AI key and a server search service'
                          : tile.modal === 'settings'
                            ? 'Configure your API key in this browser'
                          : 'Runs on your own API key (BYOK) — stored in this browser only',
                        tile.modal === 'research'
                          ? '使用你的 AI key 和服务器搜索服务'
                          : tile.modal === 'settings'
                            ? '在此浏览器中配置你的 API key'
                          : '使用你自己的 API key（BYOK）——只存在本浏览器'
                      )}
                    >
                      BYOK
                    </span>
                  )}
                  <IconChevron style={{ opacity: 0.4 }} />
                </span>
              </button>
            );
          })}
        </div>
        <FixturesCard />
      </div>
      {open && (
        <Modal
          title={t(MODAL_META[open].en, MODAL_META[open].zh)}
          width={MODAL_META[open].width}
          onClose={() => dispatch({ type: 'set_modal', modal: null })}
        >
          {open === 'focus' && <FocusPanel />}
          {open === 'research' && <ResearchPanel />}
          {open === 'compress' && <CompressPanel />}
          {open === 'diagnostics' && <DiagnosticsPanel />}
          {open === 'history' && <HistoryPanel />}
          {open === 'settings' && <AiSettingsPanel />}
        </Modal>
      )}
    </div>
  );
}
