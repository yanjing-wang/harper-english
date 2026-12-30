// 轻提示：一条不打断操作的浮层
import { useEffect, useState } from 'react';

const EVENT = 'fs-toast';

export function toast(message: string): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

export function ToastHost() {
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let timer = 0;
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setMsg(detail);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMsg(null), 2600);
    };
    window.addEventListener(EVENT, onToast);
    return () => {
      window.removeEventListener(EVENT, onToast);
      window.clearTimeout(timer);
    };
  }, []);

  if (!msg) return null;
  return (
    <div className="flash" role="status">
      {msg}
    </div>
  );
}
