// 家长区：素材库 / 成长档案 / 周报 / 备份与设置，四组分开
import { Page, TopBar } from '../components/Shell';
import { EmojiIcon } from '../components/Emoji';
import { IconChevron } from '../components/Icons';
import { go } from '../lib/router';

const GROUPS = [
  {
    title: '素材库',
    desc: '导入整集、导图照片 / srt 题库 / 老师原声、换集',
    to: 'library',
    rows: ['导入一集动画', '给这一集加导图照片、srt 题库或原声', '换一集'],
  },
  {
    title: '成长档案',
    desc: '按日期回放每一版录音',
    to: 'archive',
    rows: ['按日期翻录音', '和上一次并排听'],
  },
  {
    title: '周报',
    desc: '15 分钟看完这一周',
    to: 'report',
    rows: ['本周次数与卡壳趋势', '三版录音与五要素', '这集算过'],
  },
  {
    title: '备份与设置',
    desc: '导出 / 恢复、卡壳阈值、示范句开关',
    to: 'settings',
    rows: ['导出完整备份', '恢复备份', '改称呼与阈值'],
  },
];

export default function Parent() {
  return (
    <div>
      <TopBar title="家长区" />
      <Page>
        <div className="row-between" style={{ padding: '2px 2px 0' }}>
          <div className="muted">这里只有家长会用到的东西，孩子那三块在首页</div>
          <button className="btn btn-sm btn-quiet" onClick={() => go('home')}>
            回到首页
          </button>
        </div>

        <div className="stack" style={{ marginTop: 14, gap: 12 }}>
          {GROUPS.map((g, i) => (
            <button key={g.title} className="home-block" style={{ textAlign: 'left' }} onClick={() => go(g.to)}>
              <div className="row-between">
                <div className="row" style={{ gap: 10, alignItems: 'center' }}>
                  <EmojiIcon name={i === 0 ? 'pencil' : i === 1 ? 'ear' : i === 2 ? 'book' : 'crown'} size={30} />
                  <span className="block-title">{g.title}</span>
                </div>
                <IconChevron size={20} />
              </div>
              <div className="block-sub">{g.desc}</div>
              <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
                {g.rows.map((r) => (
                  <span key={r} className="today-chip">
                    {r}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>

        <p className="tiny" style={{ marginTop: 20, textAlign: 'center' }}>
          所有数据只在这台设备 · 视频与录音都不会上传
        </p>
      </Page>
    </div>
  );
}
