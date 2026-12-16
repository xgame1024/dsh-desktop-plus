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

## 分屏工作区（0.3.0）

分屏**接替的是产品自己的对话面板**（不额外叠一层）：注册进 `main` 时用 `key: 'conversation'` + 更低的 `priority` 把它 shadow 掉，所以外壳眼里的 `activePanelId` 始终是 `null`。这一条决定了三件事：

- `DocumentTitle` 照常把会话名写进窗口标题；
- `RightbarRoot` 照常显示右侧栏（`visible = activePanelId === null`），右侧栏在分屏里照常可用，连它的 `ExpandButton` 也会正常执行 `actions.open(sessionId)`；
- `layout.selectPanel` 全程用不上，开机就是这个界面。

**启动即分屏**：应用打开时，当前会话已经铺满主栏成为一个 pane，开机即是，无需先拖一下。没选中会话时（新建对话首页）渲染产品自己的空白首页——`conversation.content` 的 `hero` 分支，那一屏留给产品自己，不塞进 pane。

**跟随产品导航**：左栏点一个会话行就是产品自己的 `uiWorkspace.openSession`，焦点 pane 跟着换（已经是 tab 就切过去，否则替换焦点 pane 当前那个 tab）；反过来点 pane 里的 tab / 面包屑，调的也是同一个 `openSession`，所以窗口标题、右侧栏、草稿与 pane 始终一致。两个方向共用一个 `syncing` 闸门，各自只走一次。

| 手势 | 结果 |
| --- | --- |
| 把左侧会话行拖到某个 pane 的**中间 / 标题栏** | 加一个选项卡（这个会话已在别的 pane 里就搬过来） |
| 拖到某个 pane 的**四边 25%** | 在那一侧拆出新 pane（同样是搬） |
| 拖选项卡到别的 pane | 移动过去 |
| 拖选项卡到某个 pane 的**四边 25%** | 在那一侧拆出新 pane，选项卡跟着搬过去；**拖自己所在 pane 的边缘也行**，前提是那个 pane 里还有别的选项卡留下来（只剩一张时这一拖等于「切到它」，省掉一个和原 pane 内容重复的空壳） |
| 拖 pane 之间的分隔条 | 改比例 |
| 点标题栏右侧的 × | 关当前选项卡；pane 空了就消失 |

最后一个 pane 的最后一个选项卡常驻屏幕：这个界面就是对话界面，屏幕上总有东西，所以那时不画 ×。

布局记在 `localStorage['dsh-desktop-plus.split.v2']`，重启恢复；会话名单落定之后才拿它去校验，所以冷启动不会把存下来的布局误判成「会话都删了」。同一会话只在一个 pane 里：拖到别的 pane 是**搬过去**（原来那个 pane 空了就跟着消失），拆屏时也是搬进新 pane；存下来的布局里如果有重复，加载时按树的顺序只留第一个，所以带重复的旧布局会自愈。

一个 pane 可以放多个会话：除当前那个之外，其余收成标题栏右端的小 chip。想加一个，就把会话行拖到那个 pane 的**中间或标题栏**；`v1` 时代的旧布局按新语义重来，第一次启动从「当前会话一个 pane」开始。

### 每个 pane 的选项卡条

每个 pane 顶部是一条**选项卡条**：这个 pane 里的会话就是选项卡，**18px / 22px / 字重 500**（比分屏之外的标题栏大两号——并排摆着好几个会话，标题是唯一能分辨它们的东西）；当前那张用产品自己的活跃态（`--dsw-alias-state-business-primary` 蓝字 + 下方 2px 同色横条、`border-radius: 2px`），其余是 `--dsw-alias-label-tertiary`，悬停提到 secondary。**相邻选项卡彼此分开**：每张选项卡是一块内缩 5px 的 chip（`border-radius: 6px 6px 0 0`，**上圆下直**，因为它要落在行底那条线上），chip 之间留 2px 缝，缝里一条 0.5px 的 `--dsw-alias-border-l3` 竖线把两张都空闲的选项卡分开；**底色一律留白**：悬停只提词色，当前那张靠 business 蓝字和横条，选项卡上没有任何阴影或填色块，整条带子是和标题栏齐平的平面。选项卡最小 136px、最宽 268px，标题文本最宽 216px。**这一行自己带一条下划线**：整行底边一条 1px 的 `--dsw-alias-border-l3`，标题栏和内容因此有一条明确的分界；当前选项卡的横条**左右撑满整个选项卡宽度**（不再内缩 10px、没有圆角）、加高到 3px 压在它上面，所以蓝条完整盖在灰线之上，也和选项卡两侧边缘对齐。关闭 × 只在悬停或当前选项卡上出现；最后一个 pane 的最后一张选项卡常驻，不带 ×。选项卡可拖动换位 / 拖到别的 pane 就是移过去。

View 的条目在选项卡条右侧（编辑器组放自己动作的位置），仍是产品那套 business 蓝下划线，手势保持原样；它自己停在 14px / 18px / 500，高度 42px 与选项卡条齐平，蓝下划线因此仍落在行底那条线上。其中 `轨迹 / 统计` 走的是**开关侧栏**，见下一节。

### 子智能体入口（悬浮在聊天区左上角）

产品的「查看子智能体」是 `conversation.session.header.actions` 里的一条 entry，而那个 slot 归 `main.conversation`——和上面同一个 ownership 问题，分屏接管对话面板之后它就跟着页头一起不见了。分屏把它做成一枚**悬浮在聊天区左上角的胶囊**：`position: absolute` 钉在 pane 正文那个盒子里（`top: 6px; left: 10px`），**一点布局都不占**——会话有没有下级、入口显示不显示，聊天区的高度都不变，正文滚动它也钉在原地。它没塞回选项卡条，也没做成标题栏下面的一行：那一行归标题和拖拽落点，挤个计数进去就是跟 tab 抢宽度。外观是**只有底色、没有边的胶囊**：常态一层不透明底色（`--dsw-alias-bg-base`），既没有 `border` 也没有任何 elevation ——这套主题里**每个** elevation 令牌的第一条阴影都是 `--dsw-elevation-stroke`（`0 0 0 0.5px`）自己就带着一条环，正是这颗胶囊不该有的边。挡住滚到底下的消息靠的是那层不透明底色；悬停 / 按下 / 展开的着色是**叠在底色上**的（`background-image` 盖在 `background-color` 上），因为那几个 interactive 令牌是半透明的，直接换会把字透出来。`z-index: 8` 取的是产品自己那条悬浮带（正文 sticky chrome 是 6–7，输入区是 9）。

- 触发器照产品那个画：用户图标 + 直接下级数量，12px 计数，28px 高的紧凑按钮，和右边的 `…`、预览、侧栏三个按钮同一套度量；有子智能体在跑时图标角上多一个 5px 的 business 蓝脉冲点（产品那边是换成共享的 ongoing loader，这里换成不占计数位置的一个点）。
- 点开是一个浮层：每个直接子智能体一行——**状态点**（进行中 / 已完成 / 未运行）、创建描述 + 智能体名、模式与状态，右侧上排 token 合计、下排活跃耗时。耗时只在有子智能体运行时每秒走一次，浮层收起就停。
- 点一行 = 产品的 `uiWorkspace.openSession({parentSessionId, childSessionId, mode})`，和原生产品的目录是同一个动作，所以焦点 pane、窗口标题、右侧栏一起跟着换——分屏是「跟随产品导航」，所以焦点 pane 的那个选项卡会被这个子会话**换掉**（回程靠上面那条返回键）；行尾的箭头 = 把同一个地址开进**右侧栏的聊天页**（`dsh-resource://subagentchat/…`，`preferNewPane`），这个 pane 里看的东西不动，Parent 也还在。
- 目录读不到或为空时不显示，不留一个写着 0 的空入口；只有**读取失败**才显示入口，浮层里给出原因和「重试」。
- **子会话那一屏换成返回键**：原生产品把这一格交给页头谱系（面包屑 + 兄弟切换），分屏没有 lineage 那个 slot——照抄「子会话不显示入口」就等于走进死路，第一版就是这么翻的。现在这个 pane 显示 `← 父会话标题`，点一下走产品自己的 `openSession(parent)` 回去；父会话 id 先问 `ctx.sessions.subagentAddress()`（不打开也能答的直接父地址），拿不到再看会话行的 `parentId`，两个都没有才是根会话、入口照常列下级。
- 数据全是产品自己的：`useSessions`（`projectionsBySession.subagentCatalog` 与 `byId`）、`useSessionStatus`（实时 running）、`ctx.sessions.refreshProjections`（每次打开读一层「父 + 直接子」的投影，token 与耗时就住在子会话自己的投影里）。**拖进来的 pane** 没走过产品自己的 open，投影可能一次都没读过，所以入口会先替这个会话读一次（每个会话一次，失败不重试，等你在浮层里点「重试」）。渲染用的是产品 primitives 的 `IconUsersOutlineRegular` 与 `StateDot`，拿不到时退回手画的同形替代。
- 它**只列直接下级，不展开树**：点一行就进那个子会话，那个 pane 的入口随即变成它的下级——在分屏里这条路径比在原生产品的下拉里一层层展开更顺，因为它落在真正的 pane 上，而不是一个临时菜单。
- 触发器只认**点击**，没做产品那套 150ms 悬停展开：这枚胶囊就悬在正文上缘，鼠标在消息之间移动会顺手扫过它，弹来弹去的浮层比点一下更烦。

**当前边界**：浮层里没有「共享任务」区块（Team 模式那条 footer）——它挂在 `conversation.session.header.actions.subagent.footer`，同样归产品；这里只做子智能体目录本身。

### 轨迹 / 统计：侧栏与正文并存

产品把两条 View 和 `对话` 平铺在同一排选项卡上，点哪条就把整个对话换掉。那样读不动：轨迹是一条条请求和工具调用，统计是逐轮的上下文 / 耗时 / 缓存表，它们要说的都是「刚才那几句为什么这样花」，必须和消息**同时**在场才有意义。

所以分屏把 `trajectory` 和 `stats` 从「切换正文」改成「开一列侧栏」：

- 点击标题栏 View 行里的 `轨迹` / `统计` 就是开、再点一次就是关。**两条互斥**：开第二条会替换第一条。**侧栏自身不设头部**：第二个选项卡栏、标题行、× 都省掉，开关和选中态都在那条 View 行上，选中态和 `对话` 被选中时是同一套（business 蓝字 + 行上的 2px 下划条），同一时刻只有一条是选中态；开着轨迹时点回 `对话` 会顺手收掉侧栏。状态只记一条（`localStorage['dsh-desktop-plus.side.v1']`，`{ view, width }`），是整个工作区一份而不是每个 pane 一份——和对话预览同一条规则：你打开的那张表是关于你在做的事，不是关于某一个格子。
- 侧栏**在预览列的右边**，是整个工作区最外边那一列。这个 `views` 局部槽渲染在 `[data-conversation-scroll]` 里面，在流里加一列只会被预览压住，所以侧栏是个 **portal**：它挂进 `[data-conversation-content]` 这块盒子（预览列自己也定位在这块里），钉在该盒子右边缘，同时把自身宽度发布成 `--dsh-plus-side-width`——预览列用同一个变量向左让位（`right: calc(gap + var(--dsh-plus-side-width))`），滚动区把这条带补进 `padding-right`，三者各占一块，谁也不盖谁。左边缘 8px 命中条拖动改宽度（双击回到 380px，方向键 ±24px），宽度只夹下限 220，上限是它钉进去的那块工作区盒子——轨迹一行请求、统计一张花费表都是越宽越好读，所以这一列不吃固定最大值，拖到你屏幕边缘为止；高度就是它钉进去的**那块盒子本身**：`top: 0; bottom: 0`，和预览列同一条上下边，两列的底边跟对话一起落齐。这里**不写计算**是有原因的——描述可见区域的那两个量（`--dsh-conversation-viewport-height`、`--dsh-composer-height`）是产品挂在滚动区那块**子盒**上的，而这一列 portal 在外层的 `[data-conversation-content]`，压根继承不到：早先那条 `calc()` 一直在吃自己的 `100dvh - 152px` 兜底，每个窗口高度都不一样，分屏里更是差得远。铺到底不挡输入框：输入框是滚动区里的 sticky 座，`z-index: 9` 压在列（`6`）上面；两条 View 自己也各自留了底部余量（`--dsh-trajectory-bottom-clearance`、统计表自己的 `padding-bottom`）。列身是 **flex 列**，这一点是必须的：View 是装在产品的 `.viewArea` 里进来的，那个盒子的 `flex: 1`（embedded 阶段是 `flex: 1 0 auto`）只有在 flex 父容器下才成立——普通块里 View 只长到自己的内容高度，列却继续往下长，于是短表格的页脚停在面板中间、下面半列空着。中间那层 slot 锚点是 `display: contents`，所以链路是「列身 > `.viewArea` > View 根」，View 自己的 `height: 100%` 才有确定的参照。还有一条被**主动清掉**的继承：输入框高度（`--dsh-composer-height`）。轨迹的 `--dsh-trajectory-bottom-clearance` 和统计表自己的 `padding-bottom` 都在底部留出这一个高度——因为产品里它们是**满宽 View**，就压在浮动的输入框底下。这一列不是：输入框留在列的 `padding-right` 让出来的那块地方，**在列的左边**，所以它们在这里留的是一条毫无遮挡的空带（就是「底下还有一截」那条）。`SideSeat` 把这条测量在列宿主上置 `0px`，余量塌回 View 自己的几像素边距；产品自己的子盒（滚动区）留着它自己那份，别处一切照旧。内容比列长就在列内自己滚。
- 会话还是空白（没有第一轮）时这一列不出现：轨迹和统计那时候都没有内容，占着宽度只会让人以为坏了。
- 开发者工具关掉时 `轨迹` 就不在名单里，存下来的侧栏状态随之静默收起，重新打开工具再回来。

技术上只有一种做法：`conversation.session` 这个槽是 `conversation.content` factory 的子槽，一个 slot 名字只归一个 owner，插件拿不到第二次声明，自己的 slot 里也就调不到 `renderSlot`。分屏之所以能画第二份，是因为它本来就在那个 factory 的 `views` 局部槽里（`EmbeddedChat`）——那里拿到的 `renderSlot` 绑定的正是这个 factory，于是可以渲染**两次**同一个会话槽，一次给正文、一次给侧栏，各自带自己的 `view` owner prop。代价是 `conversation.session` 的两次挂载共享同一个会话 store（草稿持久化会被绑两次，写的是同一份草稿），换来的是两条 View 用的是产品自己的实现，不必照着画一遍。

**当前边界**：一列只服务一个 View。想同时看轨迹和统计，得等产品在 `conversation.view` 之外再开一条座位——现在两条 View 一前一后共用同一列。切换 View 就是换一次 `conversation.session` occurrence 的 `view`，那张表的滚动位置不跨 View 保留。

它不是原生产品的标题栏，原因是硬的：DSH 里一个 slot 名字只能由一个 entry 声明，`conversation.header` 归 `main.conversation` 所有，插件再声明一次会直接抛 `slot "…" is already declared`，并连带把 ui-conversation 自己的注册打挂；`registerFactory` 走的是同一段校验，公共的渲染入口只此一条。所以 chrome 用产品自己的**数据和扩展点**画出来：

- 选项卡标题：`useSessions` 的行数据（`displayTitle`、`parentId`、`origin`）；有父会话时完整链路放在该选项卡的 tooltip 里（`父 / 子`）；
- View 切换：`ctx.slots.entriesOfSlot('conversation.view')` 的真实名单，所以别的插件注册的 View 也会出现；切换靠 `conversation.content` 的 `views` 局部槽 + `conversation.session` 的 `view` owner prop，每个 pane 各自独立。条目在选项卡条右边；
- 右侧「…」：产品自己的 root factory `contextMenu.button`（`sessionHeader` 目标），菜单项和原生完全一致；
- 只有选项卡横向滚动，右侧动作常驻；`data-window-drag-exclude` 与产品同一套约定（只在 macOS 生效）。

pane 之间的分隔条照产品的列拖拽手柄（`AppFrame.module.css` 的 `.handle`）：**不画可见的条**，只有 8px 命中区 + 中间一条 0.5px 的 `--dsw-alias-border-l3`，光标 `col-resize` / `row-resize`。整个样式表只用 token：token 没定义就和产品一起坏，绝不写成“差不多”的十六进制兜底。

**当前边界**：别的插件 / 产品自己往 `conversation.session.header.actions`、`.utilities`、`.corner`、`.lineage` 里挂的东西渲染不出来——那些 slot 归 `conversation.session.header` 所有，插件拿不到声明。

**打开右侧栏**是唯一的例外——那个角落的入口只此一处：产品的那个按钮是 `sidebar-right` 的 `ExpandButton`，挂在 `conversation.session.header.corner`。

分屏把它放在**右上角那个 pane 的标题栏最右侧**（`dsh-plus-pane-actions` 的末位，编辑器组放自己动作的位置），不再单独占一行：

- 一个按钮管整个工作区，每个 pane 共用——右侧栏只有一列，入口也就一处，所以它只出现在树里管右上角的那片 pane 上（行分裂取 `b`、列分裂取 `a`，递归到叶子）；
- 调的是产品的 `ctx.get('sidebarRight').toggleExpanded()`，规则也一样：按钮只在右侧栏收起时出现，展开后由右侧栏自己的 chrome 负责收起；
- 按钮本体就是产品 primitives 里的紧凑 `Button`（`size="sm"` + `icon`），和旁边那个「…」菜单按钮是同一个组件、同一套度量，不是照着画的近似样式；图标用 `IconPanelLeftOutlineRegular` 并 `scaleX(-1)` 镜像，和产品自己的 corner 展开按钮同一个字形。primitives 拿不到时退回一段照抄紧凑 `Button` 度量（高 28px、内距 `0 10px`、`--dsw-radius-sm`、16px 图标，所以只有图标时也是 36px 宽）的 `button`；
- 它能用，是因为上面那条 shadow 换来的：右侧栏座位拿到 `active = true` 才会执行 `actions.open(sessionId)` 把 session surface 挂上（`SidebarRight.tsx`），surface 挂上了 `toggleExpanded()` 才有东西可展开；
- 没有 pane 的空白首页没有标题栏可挂，那一个状态下按钮浮在工作区右上角（`.dsh-plus-sidebar-float`，绝对定位，不占高度）。

**对话预览**是同一类问题，但换了做法：预览列挂在 `conversation.session.header.utilities` 那一条 entry 上（`ConversationPreviewAnchor` 把整列 portal 到 `[data-conversation-content][data-conversation-session=…]`），标题栏复刻拿不到那个 slot，整列就跟着消失。所以分屏**自己声明了一个座位**：`plus.split.pane.utility`（`kind: 'list'`、`scope: 'session'`，挂在 pane 标题栏的右侧动作区、用该 tab 的 session reference 做 Provider）；`client.preview.js` 在向原来的 utilities 注册之外，再向这个座位注册一次，每个 pane 各自有预览列。

预览列**自成一个裸列**：顶部「对话预览」标题栏、底部「跟随 / 回到当前」栏、左侧分割线都省掉，**背景透明**——它就是贴着对话右边缘的一列 Turn 梯子，浮在正文的留白上。开关挪进 pane 标题栏，**在「…」菜单左边**（`PaneHeader` 里那个 `h(PreviewToggle)`，编辑器组放自己视图动作的位置）：它开的是列而不是换正文，所以不跟 `对话 / 轨迹 / 统计` 抢同一排。按钮本体就是右边「…」菜单和侧栏展开按钮用的那个产品紧凑 `Button`（`size="sm"` + 产品自己的 `IconChevronLeft/RightOutlineRegular`，展开指右、收起指左），三个控件同一个组件，度量不可能再走散：高 28px、内距 `0 10px`（只有图标时 36px 宽）、`--dsw-radius-sm`、primary 墨色、悬停铺 `--dsw-alias-interactive-bg-hover`、按下 `--dsw-alias-interactive-bg-active`。primitives 拿不到时才退回手写同款度量的 `button`。箭头跟着状态走——展开时指向右（点它收到右边去），收起时指向左（点它放回来）。列和按钮长在两棵互不相干的树上（列是 portal，按钮在 pane chrome），所以状态走 entry 里那一个共享小 store（`runtime.previewCollapsed`，`read` / `write` / `toggle` / `subscribe`，落盘仍是 `localStorage['dsh-desktop-plus.preview.collapsed']`）：按钮写、列订阅。

收起后是一个**固定窗口**，没有滚动条：28px 宽、透明底、不画面板和分割线，游标（当前那条蓝横条）永远钉在带子的垂直中线上，滑动的是梯子本身——`.dpt-ticks` 绝对定位在 `top:50%` 上，按 `-(序号 × 10 + 5)` 平移，所以选中的那一轮正好落在中线上，上下各露出邻居。

两种手势都只负责「选一轮」：**滚轮**一格挪一轮（trackpad 的细碎 delta 会先累积到一格再走，`ctrl/⌘` 让给浏览器缩放），**点**任意一条直接跳过去；两者最终都走同一个 `jumpTo`，所以正文会跟着滚到那一轮并闪一下。滚轮监听是手工绑的 `passive: false`——React 的合成事件不保证能 `preventDefault`，那样滚轮会顺手把背后的正文也滚走。

展开态用**同一套模型**，只是量法不同：`.dpt-list` 也是 `position: relative; overflow: hidden` 的取景框，`.dpt-ladder` 绝对定位在 `top: 50%` 上，按「当前那一行自己的 `offsetTop + 高度/2`」反推平移量——行高不固定（两行提问、两行回复、可能还有一条状态行），所以不能像导轨那样用「序号 × 10」。两种状态因此是同一个交互：**游标不动，内容在它下面滑**；滚轮一格一轮，点击直接跳。

代价说清楚：展开态的列表是**固定窗口**，窗口里始终只有当前轮上下各几行，想看更远的回合就滚轮或点击过去（正文会跟着滚到那里）。想要两者兼得，只能给列表加「滚到边缘就切回滚动」，那就不再是这套模型。

**命中区照原生那样做**：每一轮是一块 28px 宽 × 10px 高的透明 hit box，2px 的横条只是它的 `::before`（12px，悬停 16px，当前 18px 蓝、右对齐）；整条其余部分 `pointer-events: none`，所以收起来之后那一条是「看得见、点得准、但不挡操作」的。想重新展开就点标题栏那个按钮。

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
