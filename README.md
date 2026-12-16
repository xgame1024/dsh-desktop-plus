# dsh-desktop-plus

## 功能概览

- **删除会话**：标题栏右侧垃圾桶、会话行垃圾桶或「…」菜单，二次确认后连同日志与缓存一起删除，归档与置顶不受影响；删掉当前会话后自动回到新会话首页。
- **批量清理**：工作区「…」→「清理会话…」，多选、一次确认，逐条给出「已删除 / 已跳过 / 失败」，失败项可单独重试。侧栏筛选切到「显示已归档」时，归档会话也能勾选——它们的勾选框画在和其他会话同一个位置上。
- **撤回与重新编辑**：用户消息可「撤回」「重新编辑」，助手回复可「撤回」。撤回带走这条及其之后的内容，被撤回的提问回到输入框，改完直接替换发送。
- **分叉即归档**：从会话行菜单、快捷键或某条消息的「分叉」得到新分支后，原会话自动归档收起；原会话还在跑活时先问一句再「停止并归档」。
- **对话预览**：对话右侧按轮次列出全文，当前轮高亮，点哪跳哪；可拖宽、可收成窄轨，滚上去自动暂停跟随。
- **候选回复**：给不给候选由模型每轮自己判断——触发条件是一行 runtime context（`prompts/suggest-replies.md` 供词，也可以用配置指向你自己的文件；「怎么给」写在工具说明里），觉得该给才给出 2–5 条「点一下就发」的短句，就排在那条回答下面（推荐那条用淡色标出，带一句说明），点击即当作普通消息发出；`Ctrl/⌘ + 1..5` 发送第 N 条。候选是留档的：点过的那条打勾并写明「已选择第 N 条」，一条没点的就留着「未选择」；没选的那组你随时可以回头补点，几轮之后再点也算数。把那条消息撤回，这一组就退回没选过、可以重选。
- **新会话设置成自动审批**：还没有任何消息的会话一创建就落到 `setAutoApproval.preset` 指定的权限预设，默认是实验性的 `auto`（自动审查模式），所以新开一轮对话就是带着审查开场。**空会话里你手选的预设会一直生效**，插件随后沿用你的选择；再点一次「新会话」，新一轮对话重新回到默认值。

## 代码结构

`lib/` 根目录放入口、浏览器 chunk 和两半公用的文件；非界面的功能实现单独收在 `host/`；`prompts/` 放可以改文案而不动代码的提示词文件。

```
lib/
├─ index.js              Host 入口（package.json main）
├─ client.js             Web 入口（exports ./client），也是 chunk 的加载根
├─ client.*.js           七个浏览器 chunk：split / forkarchive / sessions / rewind / suggest / preview / approval
├─ config.js             两半公用的名字常量（package 名、路由前缀、请求头、行 id、候选投影键）+ 配置表
└─ host/                 非界面的功能实现，一个功能一个文件
   ├─ session-admin.js            删除会话（校验、批量、日志与缓存清理）
   ├─ rewind-admin.js             撤回与重新编辑
   ├─ surface-order.js            surface 折叠与撤回计划，rewind-admin 用它
   ├─ suggest-replies.js          候选回复：工具、投影，以及引导（读文件、填占位符，作为一行 runtime context 注入）
   └─ set-auto-approval.js        新会话设置成自动审批预设
```

浏览器 chunk 由 `lib/client.js` 懒加载，形如 `require.async('./client.split.js')`：加载器只接受一级相对路径（`./name.js`），所以 chunk 与 `client.js` 同层放在 `lib/` 根下，不进子目录。

## 安装

需要 DSH 0.2.x（本机验证版本 0.2.2-rc.5）。

```sh
dsh plugin --profile desktop add dsh-desktop-plus
```

profile 名按你实际用的改。装完重启 DSH；更新时重新执行同一条命令即可。

<details>
<summary>本地开发：链接安装</summary>

```sh
dsh plugin --profile desktop add link:/absolute/path/to/dsh-desktop-plus
```

改动落在源目录，无需重装；改了 `lib/*.js` 时禁用再启用插件即可生效。

</details>

## 配置

在 profile 的 `cordis.patch.yml` 里按 id 覆盖：

```yaml
- id: dsh-desktop-plus
  config:
    allowLiveSessionDelete: false
```

| 选项 | 默认 | 说明 |
| --- | --- | --- |
| `allowLiveSessionDelete` | `true` | 允许删除 DSH 仍在内存中持有的会话。关闭后这类会话一律拒绝，需要重启应用后才能删。 |
| `suggestReplies.enabled` | `true` | 注册 `suggest_replies` 工具并在回答下面渲染候选行。关闭后工具不注册，模型侧也就没有它。 |
| `suggestReplies.maxOptions` | `3` | 一次最多几条候选（1–5）。它同时是候选行占用的快捷键位数，收起行不占。 |
| `suggestReplies.insertOnly` | `false` | 打开后点击只把候选写进草稿，发送由你自己按。 |
| `suggestReplies.guide.enabled` | `true` | 把触发条件作为一行 runtime context 注入，由模型自己判断每轮要不要给候选。关掉后工具留着、那一行撤走：只剩你在对话里主动要的时候它才会出现。 |
| `suggestReplies.guide.file` | `''` | 触发条件的绝对路径；留空用包内 `prompts/suggest-replies.md`（一句话，英文，约 282 字符）。文本里可用 `{{tool}}`、`{{range}}`（渲染成「2 to 3」或「3」，边界重合时只给一个数）、`{{maxOptions}}`、`{{minOptions}}`。「怎么给」那几条不在这个文件里，由工具说明自带。文件改了会在下一步重读，那一处让提示缓存失效一次。 |
| `suggestReplies.guide.maxBytes` | `8192` | 触发条件文件的字节上限（512–65536）。这段文字每步都要付 token，误塞大文件时按这个额度截断。 |
| `setAutoApproval.enabled` | `true` | 新对话一创建就落到 `setAutoApproval.preset` 指定的预设。默认开启（与原独立插件 `dsh-auto-review-default` 行为一致）；关闭后权限全由选择器决定。空会话里手选仍然生效，不会被改回去。 |
| `setAutoApproval.preset` | `auto` | 新会话落到哪个预设名。`auto` 需要同一个 profile 里装着 `@deepseek-ai/dsh-experimental-auto-review`；预设表里没有这个名字时只重试，最后打一行日志放弃，不改任何权限。 |
| `setAutoApproval.includeSubagents` | `false` | 是否连 subagent 子会话一起改。默认关闭：进程内子会话按设计固定 `never` 审批策略。 |
| `setAutoApproval.retryDelayMs` / `setAutoApproval.retryCount` | `300` / `10` | 预设还没进可选中表时的重试节奏；重试完仍不可用就放弃那条会话并留一行日志。 |
| `setAutoApproval.dryRun` | `false` | 只记录会切哪些会话，不改任何权限事实。 |
| `setAutoApproval.traceFile` | 空 | 给一个绝对路径，每次判定与切换按 JSONL 追加一行；写失败不影响权限结果。 |

## 使用

| 操作 | 位置 | 说明 |
| --- | --- | --- |
| 删除会话 | 标题栏右侧垃圾桶、会话行垃圾桶、「…」菜单 | 确认框写明会话标题；仍在生成回复或跑任务的会话会说明原因并拒绝；标题栏入口作用于当前会话（分屏时是聚焦 pane），删除当前会话后落到新会话首页 |
| 批量清理 | 工作区「…」→「清理会话…」 | 勾选后一次确认，结束后逐条汇总，失败项可重试；列表里显示出来的归档会话同样能勾 |
| 撤回消息 | 每条消息的操作行 | 确认框写明将清掉多少条；被撤回的提问回到输入框 |
| 再次编辑 | 用户消息的操作行 | 原文回到输入框，`Enter` 替换并发送，`Esc` 放弃 |
| 分叉即归档 | 会话行「…」→「分叉会话」、分叉快捷键、消息分叉按钮 | 三个入口走的是同一个客户端 `sessions.fork`，分叉成功后原会话归档；原会话仍在跑活时弹确认框，选「停止并归档」才会停 |
| 对话预览 | 对话右侧常驻栏 | 拖左边缘调宽、双击复位、列头可收窄；未加载的轮次点一下展开 |
| 候选回复 | 回答下面那一轮 | agent 调用 `suggest_replies` 后出现；点击即发送，`Ctrl/⌘ + 1..5` 同效；草稿里已有文字时点击改为插入到光标处。旧轮次的候选一直留着：没选的那组随时能补点，点过的那组打勾并写明「已选择第 N 条」 |

## 注意事项

- **删除是终局操作**：该会话的日志与投影缓存一并清掉；归档只把会话收起来，两者互不影响。
- 归档会话要先在侧栏「筛选会话」里选「显示已归档」才看得见；看得见就能勾、能删，删除时归档与置顶记录一并清掉。
- 删除仍被 DSH 持有的会话后，它可能在重启前以空行再出现一次，重启后即稳定。
- 撤回保留日志原文，界面按「只进不退」设计；带图的提问，图片随文本一起回到输入框，只改文字时需手动重加。
- 预览是只读的，记录保持原样。
- 候选回复不落盘、不另存配置：它从会话日志里的 `suggest_replies` 调用派生，一条候选属于它所在的那一轮，翻回去还在。选了哪条也是算出来的——之后任何一条消息如果原样复用了某条候选，那条就打勾：最新的那一组优先，点历史组的候选同样落回它自己那一组（同时把中间没人用的那组标成「未选择」）。你自己打字回的话，这一组就停在「未选择」，且仍然可以补点。撤回撤掉了那条回答候选的消息时，这一组跟着退回「没选过、可以重选」——选择跟着消息走，消息不在了选择也就不算数。
- 候选只是把你选中的那句话填进输入框并调用输入框自己的发送，忙时排队、命令仲裁、草稿保护都走宿主原有逻辑；草稿里已经有字时它插到光标处，原有文字留着。
- 子代理调用 `suggest_replies` 会收到拒绝；agent 需要你拍板时请用 `ask_user_question`——候选只适合「一句话就能回」的场合。输入框正在处理上一条发送时，候选行照旧在，那一下点不动，稍等一下即可。
- 候选不再每轮都出：触发条件作为一行 runtime context 常驻，模型读到「什么时候该给」后自己决定，所以一次候选不额外产生模型请求。早先的实现在 `agent/turn-stopping` 里补一步强制调用，实测一个九轮会话里占掉 103 次请求中的 17 次（约 14% token）；现在这份成本只是那一行从缓存里读的几十个 token。另外两个「更正确」的频道都到不了模型：`systemPrompt.section` 在预设有一节 `complete: true` 时会被静默丢弃；工具说明也同理——PTC 执行器只把 `run_code` 声明给模型，嵌套工具的说明本身走 section（`PTC_ONLY` / `TOOLS_SDK`），同样被丢掉。所以那一行 context 是模型唯一知道这个工具存在的地方。想彻底不要，把 `suggestReplies.enabled` 关掉；想留工具但不要自动出现，把 `suggestReplies.guide.enabled` 关掉。
- 候选少于 2 条时整组隐藏：一条构不成选择，一排假选项不如让你直接打字。工具在这种情况直接报错，让模型自己改进；`maxOptions` 配成 1 时才显示单条（那是你自己要的）。
- 预览栏只在有轮次时出现：新建对话首页（一轮都还没有）和历史尚未到齐时，这一栏收起，右侧不留白；游标跟着当前那一轮走，会话刚打开、轮次后到也会自己落位。
- 这些操作只给界面用，agent 侧没有入口。
- 四个确认框（删除、批量清理、撤回、分叉归档）用的都是产品自己的 `Modal` 与 `Button`（`@deepseek-ai/dsh-client-ui-primitives`）：标题行、关闭按钮、焦点陷阱、Escape 全归产品那套，插件不再自绘弹层，也不再自己实现按钮样式。外壳没暴露这套原语时不画框，只在客户端上报里记一条 `no-primitives`，因此不会出现「产品弹框旁边再摆一个手绘弹框」。
- 「新会话」的判据只有一条：会话还没有任何消息（`surface.nodes` 为空）。新建、复用空会话、草稿激活三种形态都由它覆盖，有内容的旧会话保持原样；点「新会话」按钮其实是在复用空会话，创建事件不会发，所以创建钩子只是其中一条线。
- `auto` 预设是实验功能：每个受支持的调用都会多发一次模型审查请求，也可能误放行或误拒绝。想退出来直接在权限选择器里换——空会话里手选的预设会被记住，插件随后沿用；要让所有新会话都换默认值才用 `setAutoApproval.preset` 配。
- 0.4.0 起这块功能内置，独立的 `dsh-auto-review-default` 插件就此退休；两个一起装也照常工作（写的是同一个预设），只是多余。
- 「再点新会话回到默认」这个动作是靠浏览器半区包住 `sessions.create()` 拿到的：复用一个还活着的空会话时宿主不发任何事件（`claim()` 直接返回活着的 agent），只有这条路看得见。浏览器半区没加载成功时，真正新建的会话照样会落到默认值，只是复用空会话那一下不会重置。

## 常见问题

**装上以后界面没变化？**
先重启 DSH，确认装进了当前使用的 profile。

**删除和归档有什么区别？**
归档随时可以恢复；删除把日志和缓存一起清掉，之后没有回退路径。

**撤回能撤销吗？**
目前是单向设计：撤回让模型和界面从这条消息之前重新开始，原文仍留在本地日志里，界面只往前走，暂时没有恢复入口。

## 许可

[MIT](LICENSE)

## 分屏工作区

分屏**不接管、不 shadow** 产品的会话面板：原生 `main.conversation` 照常渲染，原生 header（标题/面包屑、预设徽标、View 标签行、utilities、corner、`…` 菜单、子智能体入口、会话面板入口）原样保留。分屏只通过向 `conversation.hero.frame`（`conversation.content` factory 声明的 `hoc` 槽，可追加）注册一层 HOC 来介入：

- **单屏**：HOC 原样返回 `children`，原生标题栏 + 原生正文 + 原生输入框，一个像素都不改。
- **多屏**：HOC 不渲染原生滚动体，改为在 **content 区域** 内渲染 pane 树。每个 pane 用产品自己的 `conversation.content` factory（`embedded` 变体）渲染该会话的正文与输入框，默认使用原生 `views`（View 按原生方式切换正文，不再有侧栏式轨迹/统计）。聚焦 pane 的关闭按钮挂在原生标题栏右侧的 utilities 行（`…` 菜单旁），只关聚焦 pane、只在多于一个 pane 时出现。
- **header 跟随聚焦**：点击（或键盘聚焦）某个 pane 就把产品当前会话切到它（`uiWorkspace.openSession`），原生 header 随之显示该会话的标题、View 选中态、预设选择器、`…` 菜单、预览开关与右侧栏按钮；View 标签的操作也作用于聚焦 pane。聚焦 pane 带一圈产品焦点色的内描边（`data-dsh-plus-pane-active`），一眼可辨。侧栏点一个会话行时，该会话已在某个 pane 中则聚焦它，否则替换聚焦 pane 的会话。
- **新会话全屏**：分屏时点「新会话」（或当前会话仍是空白首页）时，分屏宿主让位，原生全屏空白首页接管 content 区域；空白会话仍同步进聚焦 pane，发出首条消息、会话离开空白态后分屏自动回来。此时隐藏 pane 关闭按钮。

| 手势 | 结果 |
| --- | --- |
| 单屏：把左侧会话行拖到 content **中部** | 打开该会话（产品原生导航，仍是单屏） |
| 单屏：拖到 content **四边 25%** | 在那一侧拆出两屏：当前会话 + 拖入会话 |
| 多屏：拖到某个 pane **中部** | 打开到这个 pane：该会话已在别的 pane 就聚焦那边，否则替换这个 pane 的会话 |
| 多屏：拖到某个 pane **四边 25%** | 在那一侧拆出新 pane（该会话已在别的 pane 就移过来，原 pane 随之消失；就是本 pane 当前会话则无操作） |
| 拖 pane 之间的分隔条 | 改比例 |
| 点标题栏右侧的关闭按钮（多于一个 pane 时） | 关闭当前聚焦的 pane |

关到只剩一个 pane 时自动回到 100% 原生单屏；最后一个 pane 不会显示 `×`。

布局记在 `localStorage['dsh-desktop-plus.split.v3']`，重启恢复；会话名单落定之后才拿它去校验，所以冷启动不会把存下来的布局误判成「会话都删了」。每个 pane 只承载一个会话，同一个会话也只在一个 pane 里：拆屏和拖拽遵循这条不变式；存下来的布局里如果有重复，加载时按树的顺序只留第一个，所以带重复的旧布局会自愈。单屏与多屏通过 pane 数量区分，layout 仍是一个分屏树。

### 实现要点与边界

- 分屏 HOC 层（`conversation.hero.frame`）在单屏时原样返回 `children`；分屏时只做一件事：把原生滚动体返回 `null` 隐藏掉。pane 树由注册在 `shell.overlay` 的 root 作用域宿主组件渲染，`createPortal` 进宿主自己持有的一个常驻 DOM 节点（位于 `conversation.content` factory 的 React ancestry 之外，避免 factory 递归渲染报错）。该节点挂在主面板列上（`main` 槽出口的父元素，跨会话切换不会重挂载），以 fixed 定位覆盖在外层 `[data-conversation-content]` 的矩形上，并随内容盒的尺寸/位置变化、会话切换与布局事件重新贴合。宿主声明了 session 作用域子槽 `plus.split.body` 与 `plus.split.pane.utility`，因此拿到 `SessionProvider` 与 `renderSlot`；每个 pane 用 `SessionProvider` 绑定自己的会话后再渲染原生正文与该 pane 的预览锚点。内层 pane 里的 `conversation.hero.frame` 通过 React context（`PaneGuard`）识别出「这是 pane 内部」，原样返回它自己的 `children`。
- pane 树挂在 root 作用域的稳定宿主里，portal 容器始终是同一个节点，不随聚焦切换变化：聚焦切换导致外层 `main.conversation`（header 与外层内容盒）重挂载时，pane 组件既不重挂载也不丢滚动位置/输入状态，只有覆盖矩形与 `data-dsh-plus-split` 标记被重新同步到新的内容盒。
- 原生 header 只有一份（聚焦会话的那一份），所以非聚焦 pane 没有独立标题栏；聚焦状态由 pane 上的 pointer down / focus 捕获并调用 `openSession`，聚焦 pane 通过 `data-dsh-plus-pane-active` 画出焦点色内描边。每屏的 `data-dsh-plus-group` 仍是拖拽命中与预览锚点定位的依据。关闭按钮注册进 `conversation.session.header.utilities`（与预览开关同一行、`…` 菜单左侧），作用对象是当前聚焦 pane，原生 New Session 空白首页期间隐藏。
- **新会话空白首页**：产品点「新会话」会复用或创建一个 blank Session 并把它设为当前会话；`isNewSessionHome()`（当前会话不存在，或 roster 行的 `blank === true`）为真时，`conversation.hero.frame` 放行原生滚动体、`SplitHost` 卸下 pane 宿主节点，原生全屏空白首页可见。`watchProduct` 在每次刷新后比较该状态，因为空白态进出不会改动 pane 树，`syncFromCurrent` 本身不会触发通知。
- **对话预览**（既有功能）：开关注册进原生 `conversation.session.header.utilities`（plus 自己的 entry，`runtime.previewCollapsed` 共享状态落盘在 `localStorage['dsh-desktop-plus.preview.collapsed']`）。单屏时预览锚点仍在原生 utilities 里，挂到原生内容盒；分屏时每个 pane 通过宿主声明的 session 作用域子槽 `plus.split.pane.utility`（带 `paneId`）各自渲染预览锚点，并按 `[data-dsh-plus-group=…]` 找到本 pane 的内容盒，因此**每屏都带自己的预览列**、只服务各自会话；此时原生 header 的锚点自动让位，避免给聚焦 pane 叠出第二列。让位的依据是 `<html>` 上的 `data-dsh-plus-split-active` 根标记（随每次布局变化同步写入，而非晚一帧才挂上的 pane 宿主节点），所以聚焦切换重挂载原生 header 时锚点不会先抢到被隐藏的外层内容盒并残留一列；锚点同时观察该标记，单屏↔分屏切换时立即重新解析宿主。预览列本身仍是一列裸的 Turn 梯子（透明底、无头部、无分割线）。
- **拖拽期间屏蔽产品投放区**：拖起会话行时 `<html>` 标上 `data-dsh-plus-split-dragging`，`PANE_CSS` 把产品的 `[data-drop-zone]`（折叠右栏的「在侧边栏打开」虚框与输入框的会话引用投放区）藏起来，否则它们的毛玻璃卡片以 z-index 72 盖住 pane 的投放预览、把整个分屏区糊掉；这一手势的落点完全由分屏层的 drag capture 处理。
- 分屏时外层原生 `[data-conversation-content]` 会被标上 `data-dsh-plus-split`：隐藏它自己的宽度手柄；pane 不再嵌套在该内容盒内，外层 `hero` 阶段的居中规则也就影响不到 pane 自己的滚动体（各自的 `embedded` 阶段规则独立生效）。
- 聚焦切换会调用产品 `openSession` 改变当前会话，原生 `main.conversation`（header 与外层 content 盒）会随会话绑定重挂载；pane 树在 root 作用域宿主里保持挂载，宿主把常驻节点重新对齐到新的外层内容盒，因此聚焦切换只换 header，不刷新各个 pane。
- 面板切换（插件管理页等 `activePanelId !== null`）时原生会话区不渲染，分屏拖拽层同步让位。

## 分叉即归档（0.3.0）

界面上三个分叉入口——会话行「…」菜单、分叉快捷键、某条消息上的分叉——最后都落到客户端的同一个方法 `ctx.sessions.fork(opts)`（`dsh-api-session-controller`）。所以这里包的是那个方法本身：子会话一建好，就用产品自己的归档（`uiWorkspace.archiveSession`）把 `opts.sessionId` 收进归档集。

这样做的三个结果：

- 归档集合、侧栏筛选、「已归档会话不能打开」全是产品原有那一份，和手动归档没有区别；
- 包的一层对分叉本身透明：返回同一个子会话 id，分叉失败照原样抛出，归档失败不会让分叉失败；
- 原会话还在跑活（回合 / 后台任务 / 子智能体 / 定时提醒）时宿主会拒绝归档。停掉别人的活需要你点头，所以拒绝会打开确认框，列出将被停止的工作，选「停止并归档」才发 `stopActivity: true`；选「保留原会话」就一项都不停，原会话照旧。

想找回原会话：侧栏「筛选会话」里选「全部对话（显示已归档）」，取消归档即可。分叉出来的子会话是独立会话，不继承归档状态（宿主对 `origin: 'subagent'` 之外的分叉不记父链），所以原会话归档不影响子会话继续跑。

## 新会话设置成自动审批（0.4.0）

权限预设有一个天生的缺口：`@deepseek-ai/dsh-permission-presets` 有意让保留名 `auto` 留在 `permission` 设置命名空间之外——`auto` 随实验包 `@deepseek-ai/dsh-experimental-auto-review` 一起出现。「新会话默认值」因此跟着配置表走（`workspace-write`、`danger-full-access` …），想让每个新会话都走自动审查，就靠插件补这一块。

本版把独立插件 `dsh-auto-review-default` 的这份逻辑（判定规则、重试、三个钩子）搬进 plus 的 Host 半区，收成一个开关 `setAutoApproval`：`session/created`、`agent/created`、`session/event` 一起保证「空会话 = 指定预设」。名字按动作和对象起——它做的是「给新会话自动设置审批」，落到哪个预设由 `preset` 决定，审查本身由 `auto` 那个预设背后的实验包负责。配置项与旧插件一一对应（`preset` / `includeSubagents` / `retryDelayMs` / `retryCount` / `dryRun` / `traceFile` 同名，只是挪到 `setAutoApproval.` 下面）。

迁移：从 profile 里移除旧插件、重启，需要改默认值就在 profile 的 `cordis.patch.yml` 里按 id 写 `setAutoApproval` 的覆盖项。旧键 `autoReview`（0.4.x 发布时用的名字）继续被接受，两个都写时以 `setAutoApproval` 为准。判定前提没变，所以行为与旧插件完全一致；要关掉这个默认值，把 `setAutoApproval.enabled` 设成 `false`。

```yaml
- id: dsh-desktop-plus
  config:
    setAutoApproval:
      preset: auto
      includeSubagents: false
```

### 0.4.1 / 0.4.2：新会话的默认值怎么落，才与选择器各管一段

0.4.0 搬进来的原插件带一个 `lockBlankSessions`：空会话被改成别的预设就立刻改回来。它和权限选择器直接冲突——选择器点一下和插件自己写一笔，落到会话日志里是**同一个** `permission/preset` 事件（事件体只有 `{ preset }`，没有 actor），所以「该不该改回来」问不出是谁写的，用户手选会在同一秒被吃掉，看着就像选择器坏了。

现在的规则是三条，各管一段时间，互不重叠：

- **手选即生效**：插件按这一条收口，`session/event` 不再监听，回滚路径也一并去掉。空会话里选的预设，在下一轮对话开始前一直有效。
- **真正的开端落默认值**：`agent/created` 且 `source` 是 `startup`（新建）或 `clear`（清空后重新开始），会话又是空的，就切到目标预设。`resume` / `compact` 保持原样——那只是「切到别的会话又切回来」，算延续而非新对话。
- **「新会话」这个动作也落默认值**：浏览器半区新增 `client.approval.js`，包住 `sessions.create()`（表头按钮、`session.new` 快捷键、品牌点一下、工作区行「+」全走它），成功后 POST `/dsh-desktop-plus/set-approval`，由宿主确认「这会话还是空的」再切。这条是必需的：复用还活着的空会话时，`claim()` 直接返回活着的 agent，`session/created` 和 `agent/created` 都不会发。

代价写在明处：手选记录不持久化，重启后被复用的空会话会按「新会话」重新落到默认值——事件里没有 actor，日志上分不出上一笔是谁写的；0.4.1 就写明了这一点，0.4.2 沿用它。

两个实现细节值得记一笔：

- 预设服务是**懒查找**（`ctx.get('permissionPresets')`）而不是 `inject`：plus 也会装在没有这个服务的 profile 里，缺服务时这半个功能安静待着，删除会话、撤回、候选回复这些主体功能照常。
- 切换动作**推迟一个 tick** 再发：钩子跑在会话创建 / 事件派发的同步路径上，当场追加一条权限事件会重入会话存储。
