# 哈珀英语 · 给 Harper 的家庭版

家庭自用的英语练习 H5。首页只有三块：跟我读 / 讲故事 / 记单词；右上角「家长」进家长区，分素材库、成长档案、周报、备份与设置四组。
纯前端、无后端、无账号，视频、原声与录音都只存在本机浏览器里。

## 仓库结构

```
.
├─ .github/workflows/deploy.yml   # push main 自动构建并发布到 GitHub Pages
├─ index.html                     # 入口页（含首屏品牌与 PWA 元信息）
├─ vite.config.ts                 # base 为 './'，PWA manifest 与图标在这里
├─ tsconfig.json
├─ package.json / package-lock.json
├─ public/                        # 原样拷进 dist 的静态文件
│  ├─ favicon.svg
│  └─ icons/                      # 192 / 512 / maskable / apple-touch / favicon png
├─ scripts/gen-icons.mjs          # 重新生成图标用（npm run icons）
└─ src/
   ├─ main.tsx / App.tsx          # 挂载与路由表（hash 路由，刷新不 404）
   ├─ pages/                      # 首页、跟我读、讲故事（三关列表 + 三关二级页）、记单词、
   │                              # 家长区、周报、成长档案、备份与设置、素材库（含集详情）
   ├─ components/                 # 播放器、九宫格、图片裁剪等
   ├─ lib/                        # IndexedDB、录音、统计、srt 解析、单词排程
   ├─ styles.css                  # 全部样式（主色 #5F9E78，底色 #FAF6EE）
   ├─ data/                       # words.json / verbs.json
   └─ assets/emoji/               # Fluent Emoji 3D 图标（已打包，离线可用）
```

## 本地跑

```bash
npm ci
npm run dev      # http://localhost:5173
npm run build    # 产出 dist/
npm run preview  # 预览 dist
```

录音需要 HTTPS 或 localhost；微信内置浏览器不给麦克风，请用 Safari / Chrome。

## 页面层级

- 首页：跟我读 / 讲故事 / 记单词，三块互不跳转；右上角「家长」是唯一家长入口。
- 讲故事：先看到热身关 / 挑战关 / 大魔王三张卡（带未做 / 已做 / 已通过），点进哪关就是独立二级页，顶部可返回列表。
- 家长区 → 素材库：导入整集；点某一集进「集详情」，里面有九宫格、导图照片、srt 题库、老师原声、这一集的录音。音频与题库只在这个详情页里管理。

## 怎么改

- 改界面文案 / 配色：`src/styles.css` 顶部的 CSS 变量与各页 JSX。
- 加一集预置问法：`src/lib/retell-script.ts`（没有 srt 时，其他集用通用问法：热身 2 题 + 挑战 8 题）。
- 改 srt 解析：`src/lib/srt.ts`（Part one 热身、Part two 挑战、Part three 参考句；Student 页给句首与关键词）。
- 改单词排程：`src/lib/wordbook.ts`；词表在 `src/data/words.json`、`verbs.json`。
- 改图标：替换 `public/icons/` 下同名文件，或改 `scripts/gen-icons.mjs` 后 `npm run icons`。
- `base` 保持 `'./'`，产物用相对路径，才能同时适配 `用户名.github.io/仓库名/`。

## 部署到 GitHub Pages

1. 新建一个仓库，把本目录内容（不是外层文件夹）传到仓库根目录的 `main` 分支。
2. 打开仓库 **Settings → Pages**，**Source 选 “GitHub Actions”**（不要选 Deploy from a branch）。
3. push 后 Actions 会自动跑 `Deploy to GitHub Pages`，构建加发布一般 1~2 分钟。
4. 完成后访问 `https://<用户名>.github.io/<仓库名>/`。

以后每次 push main 都会自动重新发布。

## 三种素材与回退

- **导图照片**：可选，拍书上的导图导入，仅作参考图；不导也能练。
- **srt 题库**：Teacher 页给问题与标准答案，Student 页给句首与关键词；不导就用通用问法（热身 2 题 + 挑战 8 题），三关都能走完。
- **老师原声**：一条 mp3，按 srt 时间点逐题播放；不导就用浏览器语音合成念题。

## 常见失败原因

- **npm ci 报锁文件不一致**：`package.json` 与 `package-lock.json` 不同步。本地 `npm install` 后把新的 lock 一起提交。
- **页面白屏、资源 404**：`base` 被改成了绝对路径（`/assets/...`）。保持 `base: './'`；本项目用 hash 路由，不需要额外 404.html。
- **部署权限不足**：Settings → Actions → General 里 Workflow permissions 选 “Read and write permissions”，并确认 Pages 的 Source 是 GitHub Actions；工作流里的 `pages: write`、`id-token: write` 不要删。
- **缓存导致还是旧版**：Service Worker 会自动更新，重开一次页面即可；必要时清除该站点数据。
- **录音没声音**：非 HTTPS（或非 localhost）环境下 getUserMedia 不可用；Safari 需要在设置里允许麦克风。

## 说明

- 不内置任何佩奇音视频，只处理家长本地导入的素材；界面标注“仅限家庭自用”。
- 数据全部在本机（IndexedDB + localStorage），换设备请用“导出完整备份”。
- 清缓存会丢数据，建议每周日导出一次备份。
