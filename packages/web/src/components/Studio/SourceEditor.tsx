/**
 * 中栏 source 编辑视图（点材料卡进入）：改标题/内容、AI 转换这份、删除。
 * 编辑的是"当前生效文本"——已转换的编辑 markdown（原文 raw 保留可另看），生料编辑 raw。
 * 生料还多一条零 key 出口：直接当 Markdown 用（跳过 AI）。
 */
import { IconCheck, IconSparkle } from './icons';
import { useStudio, type Source } from './useStudioStore';
import { useStudioActions } from './useStudioActions';
import { useI18n } from '../../lib/i18n';

export default function SourceEditor({ source }: { source: Source }) {
  const { state, dispatch } = useStudio();
  const { convertSingle } = useStudioActions();
  const { t } = useI18n();
  const editingConverted = source.status === 'converted';
  const text = editingConverted ? source.markdown : source.raw;

  const onEdit = (value: string) => {
    dispatch({
      type: 'update_source',
      id: source.id,
      patch: editingConverted
        ? { markdown: value }
        : { raw: value, meta: { ...source.meta, charCount: value.length } },
    });
  };

  /** 跳过 AI：把原文直接当标准 Markdown 用，立刻可参与排版 */
  const useAsMarkdown = () => {
    dispatch({
      type: 'update_source',
      id: source.id,
      patch: { markdown: source.raw, status: 'converted' },
    });
  };

  return (
    <div className="studio-col is-mid">
      <div className="studio-col-head">
        <button
          type="button"
          className="hh-breadcrumb"
          onClick={() => dispatch({ type: 'edit_source', id: null })}
        >
          {t('← Back to chat', '← 返回对话流')}
        </button>
      </div>
      <div className="hh-editor">
        <input
          type="text"
          value={source.title}
          onChange={(e) =>
            dispatch({ type: 'update_source', id: source.id, patch: { title: e.target.value } })
          }
          
        />
        <div className="text-muted" style={{ fontSize: 12 }}>
          {source.meta.importSummary ??
            t(
              `${source.meta.charCount.toLocaleString()} chars`,
              `${source.meta.charCount.toLocaleString()} 字`
            )}
          {' · '}
          {editingConverted
            ? t(
                'Converted — editing the standard Markdown that goes into layout',
                '已转换——正在编辑转换后的标准 Markdown'
              )
            : t(
                'Raw — editing the original text; it joins layout after conversion',
                '生料——正在编辑原文，转换后进入排版'
              )}
        </div>
        <textarea
          className="hh-editor-text"
          value={text}
          onChange={(e) => onEdit(e.target.value)}
          spellCheck={false}
          placeholder={t('Source content', '材料内容')}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={state.converting || !source.raw.trim()}
            title={t(
              'Use AI to turn this source into standard Markdown (progress shows in the chat stream)',
              '用 AI 把这份材料的原文整理成标准 Markdown（过程在对话流里）'
            )}
            onClick={() => {
              dispatch({ type: 'edit_source', id: null });
              void convertSingle(source);
            }}
          >
            <IconSparkle size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            {editingConverted
              ? t('Re-convert (from original)', '重新转换（从原文）')
              : t('AI Convert This Source', 'AI 转换这份')}
          </button>
          {source.status === 'raw' && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!source.raw.trim()}
              title={t(
                'Skip AI: treat the original text as standard Markdown and use it for layout right away',
                '跳过 AI：把原文直接当作标准 Markdown 参与排版'
              )}
              onClick={useAsMarkdown}
            >
              <IconCheck size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              {t('Use as Markdown Directly (Skip AI)', '直接作为 Markdown 使用（跳过 AI）')}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            style={{ marginLeft: 'auto', color: '#b91c1c' }}
            onClick={() => {
              if (
                window.confirm(
                  t(`Delete source "${source.title}"?`, `删除材料《${source.title}》？`)
                )
              ) {
                dispatch({ type: 'remove_source', id: source.id });
              }
            }}
          >
            {t('Delete Source', '删除材料')}
          </button>
        </div>
      </div>
    </div>
  );
}
