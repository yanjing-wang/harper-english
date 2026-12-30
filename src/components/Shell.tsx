// 页面骨架：顶部返回栏 + 底部四个入口
import type { ReactNode } from 'react';
import { go, useRoute } from '../lib/router';
import { IconBack, IconChart, IconGear, IconHome, IconMic } from './Icons';

/** 每一页的上一层：页面里不再放其它返回入口，只留左上角这一个 */
function parentOf(seg: string[], query: URLSearchParams): { path: string; params?: Record<string, string> } {
  const head = seg[0] ?? 'home';
  if (head === 'shadow' || head === 'words') return { path: 'home' };
  if (head === 'verbs') return { path: 'words' };
  if (head === 'retell') {
    return query.get('lv') ? { path: 'retell', params: { m: query.get('m') ?? '' } } : { path: 'home' };
  }
  if (head === 'library') return query.get('id') ? { path: 'library' } : { path: 'parent' };
  if (head === 'parent') return { path: 'home' };
  return { path: 'parent' }; // 周报 / 档案 / 设置都挂在家长区下
}

export function TopBar({ title, back = true }: { title?: string; back?: boolean }) {
  const { seg, query } = useRoute();
  const parent = parentOf(seg, query);
  return (
    <div className="topbar">
      {back && (
        <button
          className="backbtn"
          aria-label="返回上一层"
          onClick={() => go(parent.path, parent.params, { replace: true })}
        >
          <IconBack />
        </button>
      )}
      <h1>{title}</h1>
    </div>
  );
}

const TABS = [
  { key: 'home', label: '今天', icon: IconHome, to: 'home' },
  { key: 'archive', label: '成长档案', icon: IconMic, to: 'archive' },
  { key: 'report', label: '家长报告', icon: IconChart, to: 'report' },
  { key: 'settings', label: '备份与设置', icon: IconGear, to: 'settings' },
];

export function TabBar() {
  const { seg } = useRoute();
  const active = seg[0] ?? 'home';
  return (
    <nav className="tabbar">
      <div className="tabbar-inner">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} className={`tab${active === t.key ? ' on' : ''}`} onClick={() => go(t.to)}>
              <Icon size={22} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return <div className="page">{children}</div>;
}

/** 简单的一行小标题 */
export function SectionTitle({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="row-between" style={{ margin: '22px 2px 10px' }}>
      <div className="h3" style={{ color: 'var(--ink-2)' }}>
        {children}
      </div>
      {extra}
    </div>
  );
}
