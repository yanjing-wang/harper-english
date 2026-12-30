import { useEffect, useState } from 'react';
import { ToastHost, toast } from './components/Toast';
import { go, useRoute } from './lib/router';
import { stopAllPlayback } from './lib/media-stop';
import { stopAllRecordings } from './lib/hooks';
import { ensurePersist } from './lib/persist';
import { loadSettings } from './lib/settings';
import { todayStr } from './lib/utils';
import Archive from './pages/Archive';
import Home from './pages/Home';
import Library from './pages/Library';
import Parent from './pages/Parent';
import Report from './pages/Report';
import Retell from './pages/Retell';
import Settings from './pages/Settings';
import Shadow from './pages/Shadow';
import Verbs from './pages/Verbs';
import Words from './pages/Words';

export default function App() {
  const { seg } = useRoute();
  const page = seg[0] || 'home';
  const [backupTip, setBackupTip] = useState(false);

  useEffect(() => {
    void ensurePersist();
    const today = todayStr();
    const settings = loadSettings();
    const isSunday = new Date(`${today}T09:00:00`).getDay() === 0;
    const dismissed = localStorage.getItem('fs.backupTip.v1');
    if (isSunday && settings.backupReminder && dismissed !== today) setBackupTip(true);
  }, []);

  useEffect(() => {
    document.title = '哈珀英语 · 给 Harper 的家庭版';
  }, []);

  // 任何路由跳转（含浏览器返回）都回到顶部，不继承上一屏的滚动位置
  useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const toTop = () => {
      window.scrollTo(0, 0);
      // 浏览器恢复滚动位置发生在 popstate 之后，再压两帧确保回到 0
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        setTimeout(() => window.scrollTo(0, 0), 0);
      });
    };
    toTop();
    window.addEventListener('hashchange', toTop);
    window.addEventListener('popstate', toTop);
    return () => {
      window.removeEventListener('hashchange', toTop);
      window.removeEventListener('popstate', toTop);
    };
  }, []);

  // 路由一变（含返回、hashchange、popstate）就收口：停音视频、停合成音、停录音
  useEffect(() => {
    const kill = () => {
      stopAllPlayback();
      if (stopAllRecordings()) toast('已停止录音');
    };
    window.addEventListener('hashchange', kill);
    window.addEventListener('popstate', kill);
    return () => {
      window.removeEventListener('hashchange', kill);
      window.removeEventListener('popstate', kill);
    };
  }, []);

  // 切页时页面组件卸载，也做一遍同样的清理，不只依赖路由钩子
  useEffect(() => {
    return () => {
      stopAllPlayback();
      if (stopAllRecordings()) toast('已停止录音');
    };
  }, [page]);

  let node = <Home />;
  switch (page) {
    case 'home':
      node = <Home />;
      break;
    case 'library':
      node = <Library />;
      break;
    case 'parent':
      node = <Parent />;
      break;
    case 'shadow':
      node = <Shadow />;
      break;
    case 'retell':
      node = <Retell />;
      break;
    case 'archive':
      node = <Archive />;
      break;
    case 'words':
      node = <Words />;
      break;
    case 'verbs':
      node = <Verbs />;
      break;
    case 'report':
      node = <Report />;
      break;
    case 'settings':
      node = <Settings />;
      break;
    default:
      node = <Home />;
  }

  return (
    <div className="app">
      {node}
      <ToastHost />
      {backupTip && (
        <div className="sheet-mask" role="dialog" aria-label="周日备份提醒">
          <div className="sheet">
            <div className="h2">周日了，导出一次备份</div>
            <p className="lead" style={{ marginTop: 8 }}>
              换设备、清缓存之前，靠这份文件能救回来。今天已经备过就点「知道了」。
            </p>
            <button
              className="btn btn-primary btn-block"
              style={{ marginTop: 14, minHeight: 56 }}
              onClick={() => {
                localStorage.setItem('fs.backupTip.v1', todayStr());
                setBackupTip(false);
                go('settings');
              }}
            >
              去导出备份
            </button>
            <button
              className="btn btn-quiet btn-block"
              style={{ marginTop: 8 }}
              onClick={() => {
                localStorage.setItem('fs.backupTip.v1', todayStr());
                setBackupTip(false);
              }}
            >
              知道了
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
