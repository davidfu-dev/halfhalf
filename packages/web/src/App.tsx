import StudioApp from './components/Studio/StudioApp';
import { I18nProvider } from './lib/i18n';

/**
 * Studio 三栏是唯一界面。旧版 ScenePanel/AppLayout 已于 2026-07-28 退役删除
 * (它绕过统一输入闸,且功能已被 Studio 全覆盖)——需要考古时从 git 历史找。
 * 语言层包在最外层:默认英文,页头可切到中文。
 */
function App() {
  return (
    <I18nProvider>
      <StudioApp />
    </I18nProvider>
  );
}

export default App;
