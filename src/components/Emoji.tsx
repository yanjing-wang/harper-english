// Microsoft Fluent Emoji 3D（MIT 协议），已压到 112px 打包在本地，离线可用
import ear from '../assets/emoji/ear.png';
import book from '../assets/emoji/book.png';
import pencil from '../assets/emoji/pencil.png';
import running from '../assets/emoji/running.png';
import bolt from '../assets/emoji/bolt.png';
import monster from '../assets/emoji/monster.png';
import crown from '../assets/emoji/crown.png';

export type EmojiName = 'ear' | 'book' | 'pencil' | 'running' | 'bolt' | 'monster' | 'crown';

const SRC: Record<EmojiName, string> = { ear, book, pencil, running, bolt, monster, crown };
const ALT: Record<EmojiName, string> = {
  ear: '耳机',
  book: '摊开的书',
  pencil: '铅笔',
  running: '跑步',
  bolt: '闪电',
  monster: '小怪物',
  crown: '皇冠',
};

export function EmojiIcon({
  name,
  size = 28,
  className = '',
}: {
  name: EmojiName;
  size?: number;
  className?: string;
}) {
  return (
    <img
      className={`emoji${className ? ` ${className}` : ''}`}
      src={SRC[name]}
      alt={ALT[name]}
      width={size}
      height={size}
      style={{ width: size, height: size }}
    />
  );
}
