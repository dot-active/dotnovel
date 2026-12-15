# 项目进度 · NovelPhere (dotnovel)

_最后更新：2026-12-15_

## 记录规则（必须遵守）

1. **每次改动都要记录。** 不管是功能、修复、配置还是基础设施（例如新建 Neon 分支、改环境变量），都要在下面「变更记录」的**最上面**加一条，写清楚：日期、改了什么、为什么改、PR 编号（如果有）。改动和这份记录放在**同一个提交**里。
2. **没做完的事一律写进「未完成 / 待办」。** 做了一半、发现了但还没处理、需要我（仓库主人）亲自操作的事（比如去后台换密钥），都要写进去，并注明是哪天加的。
3. **做完了就打勾，不要删掉。** 把 `- [ ]` 改成 `- [x]`，并在后面写完成日期。完成满一个月的条目可以挪进「变更记录」。
4. **每次更新都要改上面的「最后更新」日期。**

> 查看方法：`git pull` 之后，在 VS Code 打开本文件，按 `Ctrl+Shift+V`（Mac：`Cmd+Shift+V`）预览，待办会显示成勾选框。
> 更细的代码改动可以用 `git log` 查看，或者看 VS Code 左侧「源代码管理 → 图形」。

## 未完成 / 待办

> 没做完的都在这里。每次打开先看这一节。

- [ ] **把生产环境的 Clerk 换成正式实例**（2026-12-15 加入，需要你操作）：线上现在用的是开发实例 `mighty-foal-94.clerk.accounts.dev`（`sk_test_` 密钥），有用量上限，不适合真实用户。到 Clerk 后台创建 Production 实例，在 Vercel 的 Production 环境变量里换上 `pk_live_` / `sk_live_`。
- [ ] **准备完整测试（读者 / 作者 / 管理员流程）**（2026-12-15 加入）
  - [x] 建好 Neon 测试分支 `e2e-test`（`br-royal-pond-apyuxnyp`，从 production 复制）— 2026-12-15 完成
  - [ ] （需要你操作）在 Neon 控制台把 `e2e-test` 的 Pooled 连接串填进 `.env.local` 的 `DATABASE_URL`，非 Pooled 的填进 `DIRECT_URL`
  - [ ] （需要你操作）在 Clerk 新建一个**单独的测试应用**，把它的 `pk_test_` / `sk_test_` 填进 `.env.local`（不要用生产那套）
  - [ ] 运行 `npm run build && npm start`，然后在另一个终端运行 `npm run test:e2e:full`，看报告 `tests/e2e/artifacts/report.md`
- [ ] **核实疑似 bug**（2026-12-15 加入）：创建小说时打开的 18+ 开关好像没有保存（`lib/actions/author.ts` 的 `createNovel` 没有读取 `isAdult`）。完整测试里的 AUT-12 会验证这一点。
- [ ] （可选，2026-12-15 加入）让测试能直接跑在 Vercel 预览站上：开启 Vercel 的 "Protection Bypass for Automation"，测试脚本带上它的 header；预览环境的 `DATABASE_URL` 指向测试分支。
- [ ] （可选，2026-12-15 加入）测试做完后，如果不再需要，可以删除 Neon 分支 `e2e-test`。

## 常用命令

| 目的 | 命令 |
|---|---|
| 只读测试（可以直接对线上跑） | `BASE_URL=https://www.novelphere.com npm run test:e2e` |
| 完整测试（只能对本地加测试库跑） | `npm run test:e2e:full` |
| 检查每个功能是否都有测试 | `npm run test:coverage` |
| 用 Claude 跑全站测试 | 在 Claude Code 里说「测试全部功能」，会调用 `.claude/skills/test-site` |

## 已知问题

- 暂无已确认未修复的问题（疑似 bug 见上面「未完成 / 待办」）。

## 变更记录

### 2026-12-15
- 新增本文件 `PROGRESS.md`，并在 `CLAUDE.md` 里要求每次改动都更新它。
- **新增全站 E2E 测试和 `test-site` skill**（#17）：从源码自动列出 104 个功能点（页面 / API / server action / 中间件），每个都有测试覆盖。分只读模式和完整模式。
- **修复：未登录也能打开 `/comments`、`/admin/*`**（#17）：`middleware.ts` 里的 `auth.protect()` 少了 `await`，中间件保护一直没生效。现在未登录访问会跳到登录页。
- **修复：`/novels?page=abc` 返回 500**（#17）：非数字页码现在回退到第 1 页。新建章节页的 `?order=` 也做了同样处理。
- **修复：页脚「联系我们」链接 404**（#17）：改为指向 About 页的联系部分 `/about#contact`。
- 测试修正：链接爬取按浏览器方式请求（#18）。
- 新建 Neon 测试分支 `e2e-test`。

### 2026-12-12
- 修复 SEO：生产环境不再回退到 localhost 作为站点地址（#16）。

### 2026-12-09
- 管理后台新增 R2 文件管理器（查看 / 上传 / 删除，画廊视图）。
- 删除小说时同时删除它在 R2 上的图片。
- 管理后台新增「清除全站页面缓存」按钮。

### 2026-12-07
- 新增 `/[locale]/cards` 角色卡页面（红楼梦人物卡）。

### 2026-12-01 ~ 12-02
- 性能：小说页、章节页改为静态缓存页面；屏蔽更多爬虫，避免唤醒 Neon。
- 修复：静态页面保持更新；隐藏已删除的评论。
- GA4：新用户注册时上报 `sign_up` 事件（#15）。
- 新增缓存预热脚本 `npm run warm:cache`。

### 2026-11-30
- 公开页面缓存 6 小时，可通过 `/api/revalidate` 刷新。
