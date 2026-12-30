import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';

// 首次进来补一个默认路由，保持 hash 路由可刷新
if (!window.location.hash) {
  window.history.replaceState(null, '', `${window.location.pathname}#/home`);
}

// 离线可用：Service Worker 自动更新
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
