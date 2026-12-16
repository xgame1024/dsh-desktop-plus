/**
 * Web client entry for the dsh-desktop-plus bundle.
 *
 * The browser half is split into lazy package-local chunks:
 * - `client.split.js` — the split workspace that occupies the Conversation panel
 * - `client.forkarchive.js` — forking archives the original session
 * - `client.sessions.js` — session deletion, single and multi-select
 * - `client.rewind.js` — per-message retraction and inline editing
 * - `client.suggest.js` — reply suggestions under an answer
 * - `client.approval.js` — a new conversation asks the Host to set its approval preset
 * - `client.preview.js` — the conversation preview column, whose one control
 * rides the pane header, shares its collapsed flag through this entry, and
 * keeps the turn cursor two fifths of the way down the column, drawn as a
 * selection band, with an instant jump and one wheel event per pick (wheel,
 * click and arrow keys all pick a turn)
 *
 * A chunk edit reaches a running page together with a revision bump: the bundle
 * revision is derived from THIS file's content, and the host caches every chunk
 * response under that revision. Touch this file (a comment is enough) to publish
 * new chunk bytes (restarting DSH works too); a plain reload keeps serving the
 * previous ones.
 *
 * This entry keeps the shared runtime (dictionary, late-bound translator,
 * diagnostics, hide rules, the preview column's collapsed flag, request helper,
 * stylesheet injector, the dialog button, mount helper) and mounts each chunk's
 * slots after `require.async` resolves.
 */
/**
 * Web client half of `dsh-desktop-plus`.
 *
 * Workspace session deletion. It contributes three affordances and
 * one frame-wide dialog:
 *
 * - `sidebar.workspaces.session.row.action` — the trash button in a Session
 *   row's hover strip, after the shipped archive (100) and pin (200) entries.
 * - `sidebar.workspaces.session.menu.item` — the same action as a menu row, for
 *   the menu the row's "…" trigger opens.
 * - `conversation.session.header.utilities` — the trash button on the right of
 *   the native title bar, for the current Session (the focused pane in a split);
 *   deleting it lands on a fresh New Session home.
 * - `shell.overlay` — the confirmation dialog, in the frame-wide floating layer
 *   next to the shipped archive/rename dialogs, so it clears every column's
 *   scroll container.
 *
 * Per-message conversation retraction. Each user message grows two icon buttons
 * (retract, edit again) and each finalized assistant message grows one
 * (retract). They live in the message's shipped action row, next to the copy
 * button, so a retraction control is found exactly where every other message
 * action is; a user row's controls are mounted into that row by hand, since the
 * slots stop at the row boundary. The Host half appends one surface replacement that removes
 * the clicked message and everything after it from the model-visible context;
 * this half hides the matching transcript rows through rules rebuilt from the
 * log. Every retraction confirms itself first, and a retracted user prompt —
 * like a prompt being re-edited — goes back into the composer through the
 * slot's `inputActions`.
 *
 * The Host half owns every operation. This module asks the Host for a plan
 * before it mutates anything, so a session where the change is unavailable says
 * so up front, before the click rather than after it.
 */

window.__ModuleLoader__.load({
    // The module-graph row of a bundle is its package name, so the registration id
    // must stay the full package name. The loader row id, routes and locale
    // namespace use the same `dsh-desktop-plus` name.
  id: 'dsh-desktop-plus',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /**
     * Install one chunk's stylesheet once, keyed by chunk.
     *
     * Every chunk used to carry a copy of this function; the entry owns it now, so a
     * dialog stylesheet and a message-action stylesheet cannot drift apart. The key
     * doubles as the `data-plugin-css` value, which is what makes a second call an
     * update instead of a duplicate tag.
     * @param {string} id - the chunk's key, also written to `data-plugin-css`.
     * @param {string} css - the stylesheet text.
     * @returns {HTMLStyleElement | null} the element, or null when the page has no document.
     */
    function ensureCss(id, css) {
      if (typeof document === 'undefined') return null
      const key = 'dsh-desktop-plus/' + id
      const existing = document.querySelector('style[data-plugin-css="' + key + '"]')
      const tag = existing !== null ? existing : document.createElement('style')
      tag.dataset.plugin = 'dsh-desktop-plus'
      tag.dataset.pluginCss = key
      tag.textContent = css
      if (existing === null) document.head.appendChild(tag)
      return tag
    }

    /**
     * The product's own UI primitives, when this shell exposes them.
     *
     * `@deepseek-ai/dsh-client-ui-primitives` is a platform singleton in the module
     * table, so every confirmation dialog in this bundle draws the same `Modal` and
     * `Button` the product draws for its own questions: one header, one close button,
     * one focus trap, one Escape handler, one set of footer buttons. A shell that
     * leaves the module out gets no dialog at all — each feature reports that and stays
     * quiet, rather than drawing a second, hand-made dialog beside the product's own.
     * @type {{Modal?: Function | object, Button?: Function | object} | null}
     */
    let primitives = null
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch { primitives = null }

    /**
     * Whether a module export can be rendered as a component.
     *
     * `typeof` alone is not enough: the product's `Button` is `React.forwardRef`
     * output, which is an object (`{ $$typeof, render }`), not a function. A
     * function-only test drops it, and every dialog in this bundle then renders
     * nothing at all while the click still reaches it.
     * @param {unknown} value - the export to test.
     * @returns {boolean} whether the export is a component type.
     */
    const isComponent = value =>
      typeof value === 'function' || (typeof value === 'object' && value !== null && typeof value.$$typeof === 'symbol')

    const Modal = primitives !== null && isComponent(primitives.Modal) ? primitives.Modal : null
    const Button = primitives !== null && isComponent(primitives.Button) ? primitives.Button : null

    /**
     * `react-dom`, used to mount one entry's controls inside the shipped message
     * action row (no slot reaches inside that row). Resolution is lazy and retried
     * until it succeeds, so a module graph that omits it still gets the controls,
     * rendered in the entry's own row.
     * @type {{createPortal: Function} | null}
     */
    let reactDomModule
    function reactDOM() {
      if (reactDomModule !== undefined) return reactDomModule
      try {
        const dom = require('react-dom')
        if (typeof dom?.createPortal === 'function') {
          reactDomModule = dom
          return dom
        }
      } catch {
        // Fall through: the caller renders its own row instead.
      }
      return null
    }

    /** Must match `ROUTE_PREFIX` in the bundle's Host half. */
    const ROUTE_PREFIX = '/dsh-desktop-plus'
    const DELETE_ROUTE = ROUTE_PREFIX + '/sessions/delete'

    /** Key naming this plugin's own `contextMenu.icon` contribution. */
    const MENU_ICON_KEY = 'dsh-desktop-plus.cleanup'

    /** Locale namespace this plugin owns. */
    const NS = 'dsh-desktop-plus'

    const DICT = {
      en: {
        action: 'Delete session',
        title: 'Delete this session permanently?',
        bodyNoSize: '“{title}” and its entire event log are removed from this computer. This cannot be undone.',
        bodyUntitledNoSize: 'This session and its entire event log are removed from this computer. This cannot be undone.',
        confirm: 'Delete permanently',
        cancel: 'Cancel',
        close: 'Close',
        deleting: 'Deleting…',
        failed: 'Could not delete the session',
        live: 'Strict mode is on: the Host still holds an agent for this session, and refusing it is what `allowLiveSessionDelete: false` asks for. Restart the app, then delete it.',
        active: 'This session is still running work (a turn, a job, a subagent or a terminal). Stop it first, then delete it.',
        unknown: 'This session no longer exists.',
        unresolved: 'The stored log of this session cannot be located, so nothing was deleted.',
        invalid: 'The Host refused this session id.',
        retract: 'Retract',
        editAction: 'Edit again',
        editCancelHint: 'Cancel (Esc)',
        editSendHint: 'Replace and send (Enter)',
        editImagesUnavailable: 'This message carries {count} image(s) this build cannot put back; replacing it sends the text only.',
        retractConfirmTitle: 'Retract this message?',
        retractConfirmBody: 'This message and the {count} later conversation item(s) leave the model context. Their bubbles are hidden here; the stored session log keeps the original records. This cannot be undone from the UI.',
        retractConfirmBodyLast: 'This message leaves the model context and its bubble is hidden here. The stored session log keeps the original record. This cannot be undone from the UI.',
        retractImagesBack: 'Its {count} image(s) go back into the composer together with the text.',
        retractImagesUnavailable: 'It carries {count} image(s) this build cannot put back into the composer; add them again by hand.',
        confirmRetract: 'Retract',
        rewinding: 'Retracting…',
        rewindFailed: 'Could not retract',
        imageUnreadable: 'The image in this message cannot be read back, so nothing was retracted.',
        messageRetracted: 'This message was already retracted.',
        messageUnknown: 'This message is no longer in the conversation (it may have been retracted or condensed).',
        sessionActive: 'This session is still running work. Stop it first, then retract.',
        sessionNotLive: 'This session is not open in the Host process. Send a message in it first, then retract.',
        multiAction: 'Clean up sessions…',
        multiSelectAll: 'Select all deletable sessions',
        multiRetry: 'Retry {count}',
        multiBar: '{count} session(s) selected',
        multiDelete: 'Delete…',
        multiExit: 'Exit',
        multiCheck: 'Tick this session',
        multiUncheck: 'Untick this session',
        multiTitle: 'Delete {count} session(s) permanently?',
        multiBodyNoSize: 'The stored logs of {count} session(s) are removed from this computer. This cannot be undone.',
        multiConfirm: 'Delete {count} permanently',
        multiDeleted: 'Deleted',
        multiSkipped: 'Skipped',
        multiFailed: 'Failed',
        multiOutcome: 'Deleted {deleted}, skipped {skipped}, failed {failed}.',
        multiDone: 'Done',
        suggestGroup: 'Candidate replies',
        suggestShortcut: 'Send candidate reply {n}',
        suggestNone: 'No candidate reply right now',
        suggestChosen: 'Chose option {n}',
        suggestIdle: 'Not chosen',
        suggestInserted: 'Inserted into the composer',
        suggestSend: 'Click to send this reply',
        previewTitle: 'Conversation preview',
        previewEmpty: 'Turns appear here once the conversation starts.',
        previewLoading: 'Loading…',
        previewLoadFailed: 'Could not load; click to retry',
        previewRunning: 'Generating',
        previewCollapse: 'Collapse preview',
        previewExpand: 'Expand conversation preview',
        previewResize: 'Drag to resize; double-click to fit the margin',
        previewRail: 'Turn rail — wheel, click or arrow keys pick a turn',
        previewList: 'Turns',
        previewJump: 'Go to turn {turn}',
        previewTurn: 'Turn {turn}',
        paneMenu: 'Session menu',
        paneClose: 'Close',
        paneSidebar: 'Open sidebar',
        subagentEntry: 'Subagents',
        subagentEntryCount: '{n} subagent(s)',
        subagentEntryRunning: '{n} running subagent(s)',
        subagentMenu: 'Subagent sessions',
        subagentIdle: 'Subagents not loaded',
        subagentEmpty: 'No subagents',
        subagentFailed: 'Unable to load subagents',
        subagentRetry: 'Retry',
        subagentRunning: 'running',
        subagentCompleted: 'completed',
        subagentInactive: 'not running',
        subagentModeExternal: 'External task',
        subagentModeOneShot: 'one-shot',
        subagentModeContinuable: 'continuable',
        subagentModeUnknown: 'unknown mode',
        subagentTokens: '{value} tok',
        subagentThousand: '{value}K',
        subagentMillion: '{value}M',
        subagentDuration: 'Total active duration: {duration}',
        subagentSeconds: '{s}s',
        subagentMinutes: '{m}m {s}s',
        subagentHours: '{h}h {m}m {s}s',
        subagentDays: '{d}d {h}h',
        subagentOpenAside: 'Open in sidebar',
        subagentOpenAsideLabel: 'Open {label} in the sidebar',
        subagentBack: 'Back to {title}',
        subagentParent: 'Parent session',
        sideClose: 'Close the side column',
        sideResize: 'Drag to resize the side column',
        sideToggle: 'Show {label} beside the conversation',
        forkArchiveTitle: 'Archive the original session?',
        forkArchiveBody: 'The original session “{title}” still has work in progress. Archiving stops that work first; the new branch is unaffected, and the original can be restored later from “All conversations (show archived)”.',
        forkArchiveBodyUntitled: 'The original session still has work in progress. Archiving stops that work first; the new branch is unaffected, and the original can be restored later from “All conversations (show archived)”.',
        forkArchiveActivity: 'Work that will be stopped',
        forkArchiveActivityTurn: 'The turn in progress',
        forkArchiveActivitySubagents: '{n} running subagent(s)',
        forkArchiveActivityJobs: '{n} background job(s)',
        forkArchiveActivitySchedules: '{n} scheduled reminder(s)',
        forkArchiveActivityOther: '{n} other item(s) of work ({kind})',
        forkArchiveStop: 'Stop and archive',
        forkArchiveKeep: 'Keep it',
        forkArchiveArchiving: 'Stopping and archiving…',
        forkArchiveStillActive: 'The session is still working; stop it and try again.',
        forkArchiveFailed: 'Could not archive the original session',
      },
      zh: {
        action: '删除会话',
        title: '彻底删除这个会话？',
        bodyNoSize: '“{title}”及其完整事件日志会从这台电脑上删除，且无法恢复。',
        bodyUntitledNoSize: '这个会话及其完整事件日志会从这台电脑上删除，且无法恢复。',
        confirm: '彻底删除',
        cancel: '取消',
        close: '关闭',
        deleting: '正在删除…',
        failed: '删除会话失败',
        live: '严格模式已开启：Host 仍持有这个会话的 agent，`allowLiveSessionDelete: false` 就是要求拒绝它。请重启应用后再删除。',
        active: '这个会话还有正在运行的任务（对话、作业、子代理或终端）。请先停止它，再删除。',
        unknown: '这个会话已经不存在了。',
        unresolved: '找不到这个会话的日志位置，因此没有删除任何东西。',
        invalid: 'Host 拒绝了这个会话 id。',
        retract: '撤回',
        editAction: '重新编辑',
        editCancelHint: '取消（Esc）',
        editSendHint: '替换并发送（Enter）',
        editImagesUnavailable: '这条消息带有 {count} 张图片；当前版本无法保留它们，替换后只发送文本。',
        retractConfirmTitle: '撤回这条消息？',
        retractConfirmBody: '这条消息及其之后的 {count} 条对话会从模型上下文中移除。界面里对应的气泡会被隐藏，原始记录仍保留在会话日志中。界面上无法撤销这个操作。',
        retractConfirmBodyLast: '这条消息会从模型上下文中移除，界面里对应的气泡会被隐藏。原始记录仍保留在会话日志中。界面上无法撤销这个操作。',
        retractImagesBack: '其中的 {count} 张图片会随文本一起回到输入框。',
        retractImagesUnavailable: '它带有 {count} 张图片；当前版本无法把图片放回输入框，需要手动重新添加。',
        confirmRetract: '撤回',
        rewinding: '正在撤回…',
        rewindFailed: '撤回失败',
        imageUnreadable: '读不到这条消息里的图片，因此没有执行撤回。',
        messageRetracted: '这条消息已经撤回过了。',
        messageUnknown: '这条消息已经不在当前对话里了（可能已被撤回或压缩）。',
        sessionActive: '这个会话还在运行（正在生成回复或执行工具），请先停止再撤回。',
        sessionNotLive: '这个会话当前没有在 Host 里打开；先在这个会话里发一条消息，再撤回。',
        multiAction: '清理会话…',
        multiSelectAll: '全选可删的会话',
        multiRetry: '重试 {count} 个',
        multiBar: '已选 {count} 个会话',
        multiDelete: '删除…',
        multiExit: '退出',
        multiCheck: '勾选这个会话',
        multiUncheck: '取消勾选这个会话',
        multiTitle: '彻底删除 {count} 个会话？',
        multiBodyNoSize: '这 {count} 个会话的存储日志会从这台电脑上删除，且无法恢复。',
        multiConfirm: '彻底删除 {count} 个',
        multiDeleted: '已删除',
        multiSkipped: '已跳过',
        multiFailed: '失败',
        multiOutcome: '已删除 {deleted} 个，跳过 {skipped} 个，失败 {failed} 个。',
        multiDone: '完成',
        suggestGroup: '候选回复',
        suggestShortcut: '发送第 {n} 条候选回复',
        suggestNone: '当前没有候选回复',
        suggestChosen: '已选择第 {n} 条',
        suggestIdle: '未选择',
        suggestInserted: '已插入输入框',
        suggestSend: '点一下就发',
        previewTitle: '对话预览',
        previewEmpty: '开始对话后，这里会显示轮次。',
        previewLoading: '正在加载…',
        previewLoadFailed: '加载失败，点击重试',
        previewRunning: '生成中',
        previewCollapse: '收起预览',
        previewExpand: '展开对话预览',
        previewResize: '拖动调整宽度；双击恢复自适应',
        previewRail: '回合导轨：滚轮、点击或方向键选择回合',
        previewList: '回合列表',
        previewJump: '定位到第 {turn} 轮',
        previewTurn: '第 {turn} 轮',
        paneMenu: '会话菜单',
        paneClose: '关闭',
        paneSidebar: '打开侧边栏',
        subagentEntry: '子智能体',
        subagentEntryCount: '{n} 个子智能体',
        subagentEntryRunning: '{n} 个正在运行',
        subagentMenu: '子智能体会话',
        subagentIdle: '尚未加载子智能体',
        subagentEmpty: '暂无子智能体',
        subagentFailed: '无法加载子智能体',
        subagentRetry: '重试',
        subagentRunning: '正在运行',
        subagentCompleted: '已完成',
        subagentInactive: '当前未运行',
        subagentModeExternal: '外部任务',
        subagentModeOneShot: '一次性',
        subagentModeContinuable: '可继续',
        subagentModeUnknown: '模式未知',
        subagentTokens: '{value} tok',
        subagentThousand: '{value}K',
        subagentMillion: '{value}M',
        subagentDuration: '总活跃耗时：{duration}',
        subagentSeconds: '{s}秒',
        subagentMinutes: '{m}分{s}秒',
        subagentHours: '{h}小时{m}分{s}秒',
        subagentDays: '{d}天{h}小时',
        subagentOpenAside: '在侧边栏打开',
        subagentOpenAsideLabel: '在侧边栏打开 {label}',
        subagentBack: '返回 {title}',
        subagentParent: '父会话',
        sideClose: '关闭侧栏',
        sideResize: '拖动调整侧栏宽度',
        sideToggle: '在对话旁边显示{label}',
        forkArchiveTitle: '归档原会话？',
        forkArchiveBody: '原会话“{title}”还有正在进行的工作。归档会先停止这些工作；新的分支不受影响，之后可在侧栏“全部对话（显示已归档）”里恢复原会话。',
        forkArchiveBodyUntitled: '原会话还有正在进行的工作。归档会先停止这些工作；新的分支不受影响，之后可在侧栏“全部对话（显示已归档）”里恢复原会话。',
        forkArchiveActivity: '将被停止的工作',
        forkArchiveActivityTurn: '进行中的回合',
        forkArchiveActivitySubagents: '{n} 个运行中的子智能体',
        forkArchiveActivityJobs: '{n} 个后台任务',
        forkArchiveActivitySchedules: '{n} 条定时提醒',
        forkArchiveActivityOther: '{n} 项其他工作（{kind}）',
        forkArchiveStop: '停止并归档',
        forkArchiveKeep: '保留原会话',
        forkArchiveArchiving: '正在停止并归档…',
        forkArchiveStillActive: '这个会话仍在运行，请先停止再试。',
        forkArchiveFailed: '无法归档原会话',
      },
    }

    /**
     * Pick the dictionary for the app's current language.
     * @returns {object} the active dictionary, falling back to English.
     */
    function fallbackDict() {
      const lang = typeof document === 'undefined' ? '' : document.documentElement.lang || ''
      return /^zh/iu.test(lang) ? DICT.zh : DICT.en
    }

    /**
     * Translate one key, interpolating `{name}` placeholders.
     * @param {string} key - dictionary key.
     * @param {object} [values] - placeholder values.
     * @returns {string} the text.
     */
    function fallbackText(key, values) {
      const active = fallbackDict()
      const template = active[key] ?? DICT.en[key] ?? key
      if (values === undefined) return template
      return template.replace(/\{(\w+)\}/gu, (match, name) => (name in values ? String(values[name]) : match))
    }

    /**
     * The translator this module renders with. `apply` upgrades it to the
     * Harness locale service when that service is reachable; the document
     * language fallback keeps the text correct either way, so a missing or
     * reshaped locale service still leaves every label in place.
     * @type {(key: string, values?: object) => string}
     */
    let text = fallbackText


    /**
     * The client context, kept so an affordance reads the services it needs
     * directly, rather than every component taking them as props. Both readers
     * below fall back to empty values: a deployment that omits `workspaces` and
     * `sessions` still gets the box and the bar, with sibling rows and titles
     * empty.
     */
    let clientContext = null


    const EDITOR_HEADER = 'x-dsh-desktop-plus'

    /**
     * Bumped on every change to a chunk's bytes.
     *
     * The host derives the bundle revision from THIS file, and it caches each
     * chunk response under that revision — so a chunk edit reaches a running
     * page once this number moves. Bumping it is the documented way to publish
     * new chunk code, and it rides the client report so
     * /dsh-desktop-plus/info says which build the page actually runs.
     */
    const CLIENT_REBUILD = 1

    /** Where the browser half reports what it managed to activate. */
    const CLIENT_REPORT_ROUTE = ROUTE_PREFIX + '/client-report'

    /** One report per phase and component per page load. */
    const reportedPhases = new Set()

    /**
     * Tell the Host how far the browser half got (fire and forget).
     *
     * A client bundle can be composed and served and still fail before it
     * renders anything, and these reports are what tell "not mounted" from
     * "mounted but no rows match" with developer tools unopened. The Host keeps
     * the last reports and exposes them from `/dsh-desktop-plus/info`.
     * Diagnostics keep their failures to themselves so the page runs on.
     * @param {object} payload - phase, component, and any facts worth reporting.
     */
    function reportClient(payload) {
      try {
        const key = String(payload?.phase ?? '') + ':' + String(payload?.component ?? payload?.slot ?? '')
        if (reportedPhases.has(key)) return
        reportedPhases.add(key)
        fetch(CLIENT_REPORT_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json', [EDITOR_HEADER]: '1' },
          body: JSON.stringify({
            ...payload,
            href: typeof location === 'undefined' ? '' : String(location.href),
            lang: typeof document === 'undefined' ? '' : document.documentElement.lang || '',
          }),
        }).catch(() => {})
      } catch {
        // Diagnostics report the feature and keep their failures to themselves.
      }
    }


    const hideRules = new Map()
    /** View components that redraw when a session's hidden-turn set changes. */
    const hideRuleListeners = new Set()

    /** The single style element carrying the per-session hide rules. */
    let styleTag = null

    function cssString(value) {
      return '"' + String(value).replace(/\\/gu, '\\\\').replace(/"/gu, '\\"') + '"'
    }

    /**
     * Install (once) the style element this module writes into.
     * @returns {HTMLStyleElement | null} the element, or null when the page has no document.
     */
    function ensureStyle() {
      if (typeof document === 'undefined') return null
      if (styleTag !== null) return styleTag
      const existing = document.querySelector('style[data-plugin="dsh-desktop-plus"][data-dsh-desktop-plus-dynamic]')
      styleTag = existing ?? document.createElement('style')
      styleTag.dataset.plugin = 'dsh-desktop-plus'
      styleTag.dataset.dshDesktopPlusDynamic = ''
      if (existing === null) document.head.appendChild(styleTag)
      return styleTag
    }

    /**
     * Rewrite the dynamic half of the style element from every learned rule.
     *
     * Rules are scoped by `[data-conversation-session]`, the conversation body
     * attribute, so hiding turn 3 in one session leaves every other session
     * alone. A retracted turn is addressed by its `[data-chat-turn]` value (which
     * the flow rows and collapsed process groups both carry); rows that sit
     * inside the cut turn and stay visible — the user prompt above a retracted
     * reply — are addressed by their exact `[data-chat-node-key]`.
     */
    function publishHideRules() {
      const tag = ensureStyle()
      if (tag === null) return
      const parts = []
      for (const [sessionId, rules] of hideRules) {
        const scope = '[data-conversation-session=' + cssString(sessionId) + ']'
        for (const turn of rules.turns) parts.push(scope + ' [data-chat-turn=' + cssString(String(turn)) + ']{display:none !important}')
        for (const key of rules.keys) parts.push(scope + ' [data-chat-node-key=' + cssString(key) + ']{display:none !important}')
      }
      tag.textContent = parts.join('\n')
    }

    /**
     * Merge one retraction's rules into a session's learned set.
     * @param {string} sessionId - the session.
     * @param {{turns?: number[], keys?: string[]} | undefined} rules - incremental rules.
     */
    function applyHideRules(sessionId, rules) {
      if (typeof sessionId !== 'string' || sessionId === '' || rules === undefined || rules === null) return
      const current = hideRules.get(sessionId) ?? { turns: new Set(), keys: new Set() }
      for (const turn of rules.turns ?? []) current.turns.add(turn)
      for (const key of rules.keys ?? []) current.keys.add(key)
      hideRules.set(sessionId, current)
      publishHideRules()
      for (const listener of hideRuleListeners) {
        try {
          listener(sessionId)
        } catch {
          // A listener's failure stops at that listener; the hide rule still lands.
        }
      }
    }


    /** localStorage key of the preview column's collapsed flag; client.preview.js owns the column. */
    const PREVIEW_COLLAPSED_KEY = 'dsh-desktop-plus.preview.collapsed'

    /**
     * The preview column's collapsed flag, as one shared value.
     *
     * The column lives in its own chunk and is portaled into the conversation,
     * while its control now rides the pane header — two trees that share no
     * React state. This store is what they share instead: reads are
     * synchronous, writes land on the key the column always persisted to, and
     * every subscriber redraws. It is created by the entry so neither chunk has
     * to know whether the other one is loaded.
     */
    const previewCollapsed = {
      value: null,
      listeners: new Set(),
      /**
       * @returns {boolean} whether the reader collapsed the column.
       */
      read() {
        if (this.value !== null) return this.value
        try {
          this.value = localStorage.getItem(PREVIEW_COLLAPSED_KEY) === '1'
        } catch {
          this.value = false
        }
        return this.value
      },
      /**
       * @param {boolean} next - the new flag.
       */
      write(next) {
        const value = next === true
        if (this.read() === value) return
        this.value = value
        try {
          localStorage.setItem(PREVIEW_COLLAPSED_KEY, value ? '1' : '0')
        } catch {
          // A read-only profile keeps the choice for this page only.
        }
        for (const listener of this.listeners) {
          try {
            listener(value)
          } catch {
            // One listener's failure stops at that listener; the others still get the change.
          }
        }
      },
      /** Flip the flag, which is what the pane header's one button does. */
      toggle() {
        this.write(!this.read())
      },
      /**
       * @param {(value: boolean) => void} listener - called on every change.
       * @returns {() => void} unsubscribe.
       */
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    /**
     * Issue one JSON request against this bundle's Host routes.
     * @param {string} url - route.
     * @param {object} [body] - JSON body; omitted for GET.
     * @returns {Promise<{ok: boolean, value: any, status: number}>} the parsed outcome.
     */
    async function requestJson(url, body) {
      const init =
        body === undefined
          ? { method: 'GET', headers: { [EDITOR_HEADER]: '1' } }
          : { method: 'POST', headers: { 'content-type': 'application/json', [EDITOR_HEADER]: '1' }, body: JSON.stringify(body) }
      const response = await fetch(url, init)
      const value = await response.json().catch(() => null)
      return { ok: response.ok === true && value?.ok === true, value, status: response.status }
    }

    // A factory report with no `applied` report means the module executed and the
    // client runner left it unactivated; a silent page means the bundle never ran
    // here.
    reportClient({ phase: 'factory', build: CLIENT_REBUILD })

    return {
      inject: ['slots'],
      apply(ctx) {
        /** Per-registration outcomes, reported to the Host for diagnosis. */
        clientContext = ctx
        const outcomes = []

        /**
         * Mount one slot entry, keeping its failure inside that entry and
         * reporting it while the rest of the module keeps mounting.
         * @param {string} slot - slot name.
         * @param {() => unknown} factory - the registration factory.
         */
        const mountSlot = (slot, factory) => {
          try {
            const dispose = ctx.slots.inject(slot, () => {
              try {
                const result = factory()
                reportClient({ phase: 'slot-mounted', slot })
                return result
              } catch (error) {
                reportClient({ phase: 'register-failed', slot, error: String(error?.stack ?? error) })
                return () => {}
              }
            })
            outcomes.push(slot + ':' + (typeof dispose === 'function' ? 'ok' : 'no-disposer'))
            return dispose
          } catch (error) {
            outcomes.push(slot + ':inject-failed:' + String(error?.message ?? error))
          }
        }

        // The dynamic style holds every learned hide rule; the static styles
        // travel with their feature chunks.
        try {
          publishHideRules()
        } catch (error) {
          outcomes.push('styles-failed:' + String(error?.message ?? error))
        }

        // Prefer the Harness locale service; keep the document-language
        // fallback when it is unavailable.
        try {
          const locale = ctx.get('locale')
          if (locale !== undefined && typeof locale?.register === 'function' && typeof locale?.bind === 'function') {
            locale.register(NS, DICT)
            const translate = locale.bind(NS)
            if (typeof translate === 'function') text = (key, values) => (values === undefined ? translate(key) : translate(key, values))
            outcomes.push('locale:ok')
          } else {
            outcomes.push('locale:absent')
          }
        } catch (error) {
          outcomes.push('locale:failed:' + String(error?.message ?? error))
        }

        const runtime = {
          ensureCss,
          Modal,
          Button,
          text: (key, values) => text(key, values),
          reportClient,
          getContext: () => clientContext,
          cssString,
          reactDOM,
          hideRules,
          hideRuleListeners,
          applyHideRules,
          publishHideRules,
          previewCollapsed,
          requestJson,
          mountSlot,
        }

        const state = { disposed: false }
        const features = [
          ['split', './client.split.js'],
          ['forkarchive', './client.forkarchive.js'],
          ['sessions', './client.sessions.js'],
          ['rewind', './client.rewind.js'],
          ['suggest', './client.suggest.js'],
          ['preview', './client.preview.js'],
          ['approval', './client.approval.js'],
        ]
        const load = async () => {
          const results = await Promise.allSettled(features.map(([, path]) => require.async(path)))
          if (state.disposed) return
          for (let index = 0; index < features.length; index += 1) {
            const [name] = features[index]
            const result = results[index]
            if (result.status === 'rejected') {
              reportClient({
                phase: 'chunk-failed',
                component: name,
                error: String(result.reason?.message ?? result.reason),
              })
              continue
            }
            try {
              const dispose = result.value?.mount?.(ctx, runtime)
              if (typeof dispose === 'function') {
                // The chunk keeps its registrations inside the plugin context, so
                // they go away with it; a disposer is supported for a future chunk.
                outcomes.push('chunk-mounted:' + name)
              } else {
                outcomes.push('chunk-mounted:' + name)
              }
            } catch (error) {
              reportClient({ phase: 'mount-failed', component: name, error: String(error?.stack ?? error) })
            }
          }
          reportClient({ phase: 'applied', outcomes, hasSlots: ctx.get('slots') !== undefined })
        }
        load().catch(error => reportClient({ phase: 'load-failed', error: String(error?.stack ?? error) }))
        ctx.effect(
          () => () => {
            state.disposed = true
          },
          'dsh-desktop-plus: split client load',
        )
      },
    }
  },
})
