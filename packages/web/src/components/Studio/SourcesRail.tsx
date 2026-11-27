/**
 * 左栏 Sources：添加入口 + 材料卡列表。
 * uploadPanel 是外层 DocumentDropSurface 的拖放引导/附件状态区，渲染在列表下方
 * （拖放错误、OCR 提示都在那里显示）。
 */
import type { ReactNode } from 'react';
import { IconAlert } from './icons';
import AddSourceMenu from './AddSourceMenu';
import SourceCard from './SourceCard';
import { IconFile } from './icons';
import { useStudio } from './useStudioStore';
import { useI18n } from '../../lib/i18n';

export default function SourcesRail({ uploadPanel }: { uploadPanel: ReactNode }) {
  const { state, storageDegraded } = useStudio();
  const { t } = useI18n();
  return (
    <div className="studio-col is-left">
      <div className="studio-col-head">
        {t('Sources', '来源')}
        <small>
          {state.sources.length > 0 &&
            t(`${state.sources.length} source${state.sources.length === 1 ? '' : 's'}`, `${state.sources.length} 份`)}
        </small>
      </div>
      <div className="studio-col-body">
        <AddSourceMenu />
        {storageDegraded && (
          <div className="hh-msg-warn" style={{ fontSize: 12, marginBottom: 8 }}>
            <IconAlert />{' '}
            {t(
              'Browser storage is unavailable or full: sources stay in this session only and are lost on refresh.',
              '浏览器存储不可用/已满：材料只保留在本次会话，刷新会丢'
            )}
          </div>
        )}
        {state.sources.length === 0 ? (
          <div className="hh-empty">
            <span className="hh-empty-icon" aria-hidden="true"><IconFile size={26} /></span>
            <b>{t('No sources yet', '还没有材料')}</b>
            <br />
            {t(
              'Drop a Word / PDF file anywhere on the page, or click "+ Add Source" above.',
              '把 Word / PDF 拖到页面任意位置，或点上方「＋ 添加材料」。'
            )}
            <br />
            {t(
              'Checked sources are concatenated in order into one cheat sheet.',
              '勾选的材料会按顺序拼成一份小抄。'
            )}
          </div>
        ) : (
          state.sources.map((s) => <SourceCard key={s.id} source={s} />)
        )}
        {uploadPanel}
      </div>
    </div>
  );
}
