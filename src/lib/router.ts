// 极简 hash 路由：不用 react-router，GitHub Pages 子路径下也稳
import { useEffect, useState } from 'react';

function currentHash(): string {
  return window.location.hash.replace(/^#\/?/, '');
}

export interface Route {
  seg: string[]; // 路径分段，例如 ['clips','abc']
  query: URLSearchParams;
}

export function useRoute(): Route {
  const [hash, setHash] = useState(currentHash);
  useEffect(() => {
    const onChange = () => setHash(currentHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const [path, search = ''] = hash.split('?');
  return {
    seg: path.split('/').filter(Boolean),
    query: new URLSearchParams(search),
  };
}

export function go(
  path: string,
  params?: Record<string, string | undefined>,
  opts?: { replace?: boolean },
): void {
  const q = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, v);
  }
  const s = q.toString();
  const url = `#/${path.replace(/^\/+/, '')}${s ? `?${s}` : ''}`;
  // 返回上一层用 replace：不新增历史记录，避免来回打转
  if (opts?.replace) window.location.replace(url);
  else window.location.hash = url;
}

export function backTo(fallback = 'home'): void {
  if (window.history.length > 1) window.history.back();
  else go(fallback);
}
