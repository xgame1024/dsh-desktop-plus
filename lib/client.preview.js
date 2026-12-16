/**
 * Web client chunk: the turn-by-turn conversation preview column.
 *
 * Loaded by \`lib/client.js\` through \`require.async('./client.preview.js')\`.
 * The entry passes the shared runtime (text, reportClient, getContext,
 * cssString, reactDOM, hide rules, mountSlot) to \`mount\`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.preview.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    let runtime = null
    const text = (key, values) => runtime.text(key, values)
    const reportClient = payload => runtime.reportClient(payload)
    const getContext = () => runtime.getContext()
    const cssString = value => runtime.cssString(value)
    const reactDOM = () => runtime.reactDOM()
    /** Session id -> learned hide rules; replaced by the runtime's map in mount. */
    let hideRules = new Map()
    /** View components that redraw when a session's hidden-turn set changes. */
    let hideRuleListeners = new Set()
    /** The client context, set by mount; jumpTo reads it lazily. */
    let clientContext = null
    /** The column's static CSS. */
    const PREVIEW_CSS =       // is mounted it would duplicate every Turn and cover the transcript with
      // its hover card. The rail's nav is the only `nav[aria-label]` inside the
      // transcript scrollport; the header breadcrumb nav is outside it.
      '[data-dsh-desktop-plus-preview="on"] [data-conversation-scroll] nav[aria-label]{display:none!important}' +
      // The conversation's own right-edge width handle sits beside the preview
      // column's left-edge handle; remove the ambiguous neighbour.
      '[data-dsh-desktop-plus-preview="on"] [data-width-handle="right"]{display:none!important}' +
      // The preview is a real split pane: the scroll body gives the preview
      // room on the right, and the chat stays centered in the remaining area.
      '[data-dsh-desktop-plus-preview="on"] [data-conversation-scroll]{padding-left:0;padding-right:var(--dpt-pad-right,0px)}' +
      // That padding re-centers the transcript half a padding-width left, while
      // the host positions its left width handle from the unpadded body: unfixed,
      // the strip lands inside the message column and turns text-selection drags
      // into width drags. Follow the shift; clamp it to the gutter left over.
      '[data-dsh-desktop-plus-preview="on"] [data-width-handle="left"]{right:calc(50% + var(--dsh-chat-content-width)/2 + 24px + var(--dpt-pad-shift,0px))!important;width:max(0px,min(10px,calc((100% - var(--dsh-chat-content-width))/2 - 24px - 24px - var(--dpt-pad-shift,0px))))!important}' +
      // The side column (dsh-desktop-plus split workspace) lives in this same box and
      // publishes its width here, so the preview steps aside and each column keeps
      // its own width.
      '.dpt-preview{position:absolute;top:0;right:calc(var(--dpt-preview-gap,8px) + var(--dsh-plus-side-width,0px));bottom:0;z-index:5;display:flex;flex-direction:column;width:var(--dpt-preview-width,320px);min-width:0;background:rgba(0,0,0,.03);background:color-mix(in srgb,var(--dsw-alias-label-primary,#0f1115) 3%,transparent);color:var(--dsw-alias-label-primary,#0f1115);font-family:inherit;transition:width .18s cubic-bezier(.2,.8,.2,1);--dpt-anchor:40%}' +
      '.dpt-preview[data-resizing="true"]{transition:none}' +
      // Collapsed is the product's own turn rail: a bare ladder of bars on the
      // transcript's edge, where panel, rule and title give way to the bars. Its
      // control is the pane header's button now.
      '.dpt-preview[data-collapsed="true"]{width:28px;background:transparent;pointer-events:none}' +
      '.dpt-resize{position:absolute;top:0;bottom:0;left:-4px;z-index:3;width:8px;cursor:col-resize}' +
      '.dpt-resize::after{content:"";position:absolute;top:0;bottom:0;left:3.5px;width:1px;background:transparent;transition:background .12s ease}' +
      '.dpt-resize:hover::after,.dpt-resize[data-dragging="true"]::after{background:var(--dsw-alias-state-business-primary,#4176e6)}' +
      '.dpt-resize:focus-visible{outline:none}' +
      '.dpt-resize:focus-visible::after{background:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6))}' +
      // Same window model as the collapsed rail: the list is a clipping frame,
      // the ladder slides under a fixed centre line, and the row you are on is
      // always the row on that line. Rows have variable heights, so the shift is
      // measured off the active row rather than computed from an index.
      '.dpt-list{position:relative;flex:1;min-height:0;overflow:hidden}' +
      '.dpt-ladder{position:absolute;left:8px;right:8px;top:0;transform:translateY(var(--dpt-ladder-shift,0px));transition:transform .18s cubic-bezier(.2,.9,.25,1)}' +
      // The second layer carries the half of the active row that a streaming reply
      // keeps growing: it must land instantly, while the layer above it carries the
      // Turn-to-Turn movement that should slide.
      '.dpt-ladder-inner{position:relative;transform:translateY(var(--dpt-ladder-center,0px))}' +
      // The cursor is its own layer and stays outside either transform:
      // the ladder slides UNDER it. Nothing here animates, so it holds its place,
      // keeps one transition and stays on its pixel while a reply streams.
      // A selection frame drawn in place of a pointer: the box is pinned to the
      // centre line and only its HEIGHT follows the selected row, so the frame
      // holds still while the ladder slides under it. The 2px accent lives inside
      // the box, so pointer and frame read as one object.
      '.dpt-cursor{position:absolute;top:var(--dpt-anchor,40%);right:4px;left:4px;z-index:2;box-sizing:border-box;height:var(--dpt-cursor-height,44px);border:1px solid rgba(65,118,230,.45);border:1px solid color-mix(in srgb,var(--dsw-alias-state-business-primary,#4176e6) 45%,transparent);background:rgba(65,118,230,.07);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#4176e6) 7%,transparent);border-right:0;border-left:0;border-radius:0;transform:translateY(-50%);pointer-events:none}' +
      '.dpt-rail .dpt-cursor{right:0;left:0;height:14px;top:var(--dpt-anchor,40%)}' +
      // The 1px thread that strings the Turn dots together. It belongs to the
      // inner layer, where the rows live, so it rides the half-row centring
      // offset with them; on the outer ladder it drifted out of the dots by
      // half a row. It runs from the first dot (16px down the row) to the last
      // dot's bottom edge (96px row - 16px dot top - 5px dot = 75px off the
      // inner layer's bottom). With one Turn the thread has nothing to string —
      // it would hang above and below the single dot — so the rail draws the
      // dot alone.
      '.dpt-ladder-inner::before{content:"";position:absolute;left:30px;top:16px;bottom:75px;width:1px;background:var(--dsw-alias-border-l2,rgba(0,0,0,.1))}' +
      '.dpt-ladder[data-single="true"] .dpt-ladder-inner::before{display:none}' +
      // Every row is the SAME height: the ladder reads as a ladder, and the
      // selection band around the cursor holds one size from Turn to Turn. The
      // content is clamped to what fits (two lines of prompt, one of reply, one
      // status line) and anything longer is cut off at the row's edge.
      '.dpt-row{position:relative;display:flex;box-sizing:border-box;gap:10px;width:100%;height:96px;padding:8px 8px 8px 6px;overflow:hidden;border:0;border-radius:0;background:transparent;color:inherit;text-align:left;cursor:pointer;font:inherit}' +
      // Hover paints the same band the cursor does — a fill with a hairline on
      // its top and bottom edges and nothing on the sides, added as inset shadows
      // so the row keeps one height with the pointer over it.
      '.dpt-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.04));box-shadow:inset 0 1px 0 var(--dsw-alias-border-l2,rgba(0,0,0,.1)),inset 0 -1px 0 var(--dsw-alias-border-l2,rgba(0,0,0,.1))}' +
      '.dpt-row:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6));outline-offset:-2px}' +
      '.dpt-no{position:relative;flex:none;width:30px;padding-top:1px;text-align:center;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;line-height:18px;color:var(--dsw-alias-label-tertiary,#8b929a);font-variant-numeric:tabular-nums}' +
      '.dpt-no::after{content:"";position:absolute;right:3px;top:8px;width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-bg-base,#fff);box-shadow:inset 0 0 0 1px var(--dsw-alias-label-tertiary,#8b929a)}' +
      '.dpt-row[data-active="true"] .dpt-no::after{background:var(--dsw-alias-state-business-primary,#4176e6);box-shadow:0 0 0 3px rgba(65,118,230,.16)}' +
      '.dpt-main{min-width:0;flex:1}' +
      '.dpt-prompt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12.5px;line-height:1.55;font-weight:500;letter-spacing:.002em;color:var(--dsw-alias-label-primary,#0f1115)}' +
      '.dpt-row[data-active="true"] .dpt-prompt{font-weight:600}' +
      '.dpt-reply{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;margin-top:2px;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary,#5d646c)}' +
      '.dpt-meta{display:flex;align-items:center;gap:5px;min-height:16px;margin-top:4px;font-size:10.5px;line-height:16px;color:var(--dsw-alias-label-tertiary,#8b929a)}' +
      '.dpt-meta[data-running="true"]{color:var(--dsw-alias-state-business-primary,#4176e6)}' +
      '.dpt-pulse{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-business-primary,#4176e6);animation:dpt-preview-pulse 1.4s ease-in-out infinite}' +
      '@keyframes dpt-preview-pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}' +
      '.dpt-empty{position:absolute;top:50%;right:0;left:0;padding:0 14px;transform:translateY(-50%);color:var(--dsw-alias-label-tertiary,#8b929a);font-size:12px;line-height:1.6}' +
      // A fixed window, with scrolling kept out of it: the ladder is positioned
      // absolutely and shifted so the selected Turn's bar lands on the strip's
      // vertical centre — the cursor holds still and the ladder slides under it
      // (wheel and click pick a Turn). Widths are explicit on every level: a
      // centred shrink-to-fit strip whose children are 100% resolves to zero
      // width and paints nothing.
      '.dpt-rail{display:none;position:relative;flex:1;width:100%;min-height:0;overflow:hidden}' +
      '.dpt-ticks{position:absolute;left:0;right:0;top:0;display:flex;flex-direction:column;align-items:stretch;transform:translateY(var(--dpt-tick-shift,-5px));transition:transform .18s cubic-bezier(.2,.9,.25,1)}' +
      // The hit box is the product's own mark: the full width of the rail and
      // 10px tall per Turn (ui-chat TurnNavigator .mark), with the 2px bar drawn
      // as a pseudo-element. That gives the pointer a real target, carried by the
      // rail's own geometry rather than a decoration laid on top of it.
      '.dpt-tick{position:relative;flex:none;width:100%;height:10px;padding:0;border:0;background:transparent;cursor:pointer}' +
      '.dpt-tick::before{content:"";position:absolute;top:50%;right:3px;width:12px;height:2px;border-radius:2px;background:var(--dsw-alias-border-l4,rgba(0,0,0,.16));transform:translateY(-50%);transition:width .12s ease,background .12s ease}' +
      '.dpt-tick:hover::before{width:16px;background:var(--dsw-alias-label-tertiary,#8b929a)}' +
      '.dpt-tick[data-active="true"]::before{width:18px;background:var(--dsw-alias-state-business-primary,#4176e6)}' +
      '.dpt-tick:focus-visible{outline:none}' +
      '.dpt-tick:focus-visible::before{box-shadow:0 0 0 2px var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#4176e6))}' +
      '.dpt-preview[data-collapsed="true"] .dpt-list{display:none}' +
      // The rail is chrome-less, so only its marks take the pointer: everything
      // else in the strip reads as the transcript's own edge (ui-chat's rail
      // does the same with pointer-events).
      '.dpt-preview[data-collapsed="true"] .dpt-rail{display:flex;pointer-events:none}' +
      '.dpt-preview[data-collapsed="true"] .dpt-ticks{pointer-events:auto}' +
      '.dpt-preview[data-collapsed="true"] .dpt-resize{display:none}' +
      // The landing flash marks the row the same way: two blue edges, top and bottom.
      '[data-dsh-desktop-plus-preview-flash]{box-shadow:inset 0 2px 0 var(--dsw-alias-state-business-primary,#4176e6),inset 0 -2px 0 var(--dsw-alias-state-business-primary,#4176e6)!important;transition:box-shadow .15s ease}' +
      // The light palette's surfaces all resolve to the base white itself
      // (bg-layer-1/2/3 equal neutral-bluish-00), so a translucent "layer"
      // colour paints nothing on white while it shows plainly on the dark
      // palette. Paint a step of the label colour instead: it is black on
      // light and near-white on dark, and dark takes the smaller step because
      // a brighten reads louder than a darkening of the same amount.
      '@media (prefers-color-scheme: dark){.dpt-preview{background:rgba(255,255,255,.012);background:color-mix(in srgb,var(--dsw-alias-label-primary,#f5f6f7) 1.2%,transparent)}}' +
      'body[data-ds-dark-theme] .dpt-preview:not([data-collapsed="true"]){background:rgba(255,255,255,.012);background:color-mix(in srgb,var(--dsw-alias-label-primary,#f5f6f7) 1.2%,transparent)}' +
      '@media (prefers-reduced-motion:reduce){.dpt-preview,[data-dsh-desktop-plus-preview="on"] [data-conversation-scroll]{transition:none}.dpt-pulse{animation:none}}'

    const PREVIEW_WIDTH_KEY = 'dsh-desktop-plus.preview.width'
    const PREVIEW_WIDTH_MODE_KEY = 'dsh-desktop-plus.preview.width-mode'
    const PREVIEW_DEFAULT_WIDTH = 320
    const PREVIEW_GUTTER = 8
    /** Width of the collapsed rail: the product's own turn-rail frame, 28px. */
    const PREVIEW_COLLAPSED_WIDTH = 28
    /** One rail mark's pitch in px; the same number the stylesheet gives a tick. */
    const PREVIEW_TICK_PITCH = 10
    /**
     * Where the selection sits in the column, as a fraction of its height
     * measured from the TOP: two fifths, i.e. three fifths of the way up from the
     * bottom. Above the middle, so the Turns a reader is heading towards stay
     * visible under the cursor. Must agree with --dpt-anchor in the stylesheet.
     */
    const PREVIEW_ANCHOR = 0.4
    const EMPTY_PREVIEW_TURNS = []

    /** Fallback chat hook for a build that leaves `useChat` off this slot. */
    function useNoChat() {
      return EMPTY_PREVIEW_TURNS
    }

    /** Fallback projection hook; a missing projection reads as absent. */
    function useNoProjection() {
      return undefined
    }

    /** Fallback Session hook; a snapshot it cannot see reads as idle. */
    function useNoSession() {
      return false
    }

    /**
     * Clamp a stored or dragged preview width into its contract range.
     * @param {number} value - candidate width.
     * @returns {number} an integer width between the two bounds.
     */
    function clampPreviewWidth(value, maximum = 440) {
      if (!Number.isFinite(value)) return PREVIEW_DEFAULT_WIDTH
      return Math.min(maximum, Math.max(160, Math.round(value)))
    }

    /**
     * Read the persisted preview width.
     * @returns {number} the stored width, or the default.
     */
    function readPreviewWidth() {
      try {
        if (typeof window === 'undefined') return PREVIEW_DEFAULT_WIDTH
        const raw = window.localStorage.getItem(PREVIEW_WIDTH_KEY)
        return raw === null ? PREVIEW_DEFAULT_WIDTH : clampPreviewWidth(Number(raw), 640)
      } catch (_storageUnavailable) {
        return PREVIEW_DEFAULT_WIDTH
      }
    }

    /**
     * The collapsed flag this column shares with the pane header's button.
     *
     * The column lost its own header, so the control lives in the pane chrome
     * and the two meet on the entry's store: the column subscribes, the header
     * toggles. A build that omits the store (an older entry) reads as expanded and
     * the column keeps working.
     * @returns {object | null} the shared store, when there is one.
     */
    function collapsedStore() {
      const store = runtime === null ? null : runtime.previewCollapsed
      return store === null || store === undefined ? null : store
    }

    /**
     * Read how the column's width follows the conversation area.
     * @returns {'auto' | 'manual'} `auto` until the reader drags the edge.
     */
    function readPreviewWidthMode() {
      try {
        if (typeof window === 'undefined') return 'auto'
        return window.localStorage.getItem(PREVIEW_WIDTH_MODE_KEY) === 'manual' ? 'manual' : 'auto'
      } catch (_storageUnavailable) {
        return 'auto'
      }
    }

    /**
     * Persist one preview preference.
     * @param {string} key - storage key.
     * @param {string | number} value - value to store.
     */
    function storePreview(key, value) {
      try {
        if (typeof window !== 'undefined') window.localStorage.setItem(key, String(value))
      } catch (_storageUnavailable) {
        // A full or disabled storage leaves the preference for this page only.
      }
    }

    /**
     * Normalize one preview text field.
     * @param {unknown} value - wire value.
     * @returns {string} the string, or an empty one.
     */
    function previewTextOf(value) {
      return typeof value === 'string' ? value : ''
    }

    /**
     * Merge the loaded-window navigation items with the Host turn outline.
     *
     * The outline names every Turn and carries the seq needed to load one that
     * is not in the window; the loaded items carry the anchor and the richer
     * previews. Entry objects are reused while their fields are unchanged so a
     * streaming reply re-renders only the row it belongs to.
     * @param {readonly object[]} items - loaded navigation items.
     * @param {unknown} outline - `turnOutline` projection value, treated as wire data.
     * @param {Map<number, object>} cache - entry cache owned by one mounted column.
     * @returns {readonly object[]} every known Turn, ascending.
     */
    function mergePreviewTurns(items, outline, cache, skippedTurns, firstLoadedSeq, lastLoadedSeq) {
      const byTurn = new Map()
      if (Array.isArray(outline)) {
        for (const raw of outline) {
          if (raw === null || typeof raw !== 'object') continue
          const turn = raw.turn
          if (!Number.isSafeInteger(turn) || turn < 0) continue
          if (skippedTurns?.has(turn) === true) continue
          byTurn.set(turn, {
            turn,
            seq: Number.isSafeInteger(raw.seq) ? raw.seq : null,
            prompt: previewTextOf(raw.prompt),
            response: previewTextOf(raw.response),
            loaded: false,
          })
        }
      }
      if (Array.isArray(items)) {
        for (const item of items) {
          if (item === null || typeof item !== 'object') continue
          const turn = item.turn
          if (!Number.isSafeInteger(turn) || turn < 0) continue
          if (skippedTurns?.has(turn) === true) continue
          const previous = byTurn.get(turn)
          byTurn.set(turn, {
            turn,
            seq: previous === undefined ? null : previous.seq,
            prompt: previewTextOf(item.prompt) || (previous === undefined ? '' : previous.prompt),
            response: previewTextOf(item.response) || (previous === undefined ? '' : previous.response),
            loaded: true,
          })
        }
      }
      for (const turn of cache.keys()) {
        if (!byTurn.has(turn)) cache.delete(turn)
      }
      if (firstLoadedSeq !== null && lastLoadedSeq !== null) {
        for (const [turn, entry] of byTurn) {
          if (entry.loaded) continue
          if (entry.seq === null) continue
          if (entry.seq >= firstLoadedSeq && entry.seq <= lastLoadedSeq) byTurn.delete(turn)
        }
      }
      const result = []
      for (const turn of [...byTurn.keys()].sort((left, right) => left - right)) {
        const entry = byTurn.get(turn)
        const previous = cache.get(turn)
        if (
          previous !== undefined
          && previous.prompt === entry.prompt
          && previous.response === entry.response
          && previous.loaded === entry.loaded
          && previous.seq === entry.seq
        ) {
          result.push(previous)
        } else {
          cache.set(turn, entry)
          result.push(entry)
        }
      }
      return result
    }

    /** Selector over the loaded Turn navigation items. */
    function selectPreviewTurns(snapshot) {
      return snapshot?.navigation?.items?.() ?? EMPTY_PREVIEW_TURNS
    }

    /** Selector over the Session's running flag. */
    function selectPreviewRunning(snapshot) {
      return snapshot?.running === true
    }

    /**
     * Selector over the loaded window's first anchor seq.
     * @param {object} snapshot - chat snapshot.
     * @returns {number | null} the seq, or null while the window holds no node.
     */
    function selectFirstLoadedSeq(snapshot) {
      const order = snapshot?.order
      if (!Array.isArray(order) || order.length === 0) return null
      const seq = snapshot.nodes?.get?.(order[0])?.anchorSeq
      return Number.isSafeInteger(seq) ? seq : null
    }

    /**
     * Selector over the loaded window's last anchor seq.
     * @param {object} snapshot - chat snapshot.
     * @returns {number | null} the seq, or null while the window holds no node.
     */
    function selectLastLoadedSeq(snapshot) {
      const order = snapshot?.order
      if (!Array.isArray(order) || order.length === 0) return null
      const seq = snapshot.nodes?.get?.(order[order.length - 1])?.anchorSeq
      return Number.isSafeInteger(seq) ? seq : null
    }

    /**
     * One Turn row in the preview ladder.
     *
     * Memoized on the facts the row draws, so a streaming reply re-renders one
     * row in a long conversation.
     */
    const PreviewTurnRow = React.memo(function PreviewTurnRow({
      entry, display, active, pending, failed, running, onJump, registerRow,
    }) {
      const meta = previewRowMeta(entry, pending, failed, running)
      return h(
        'button',
        {
          type: 'button',
          className: 'dpt-row',
          'data-active': active ? 'true' : 'false',
          'aria-current': active ? 'true' : undefined,
          'aria-busy': pending ? 'true' : undefined,
          'aria-label': text('previewJump', { turn: display }),
          ref: node => { registerRow(entry.turn, node) },
          onClick: () => { void onJump(entry) },
        },
        h('span', { className: 'dpt-no' }, String(display).padStart(2, '0')),
        h(
          'span',
          { className: 'dpt-main' },
          h('span', { className: 'dpt-prompt' }, entry.prompt === '' ? text('previewTurn', { turn: display }) : entry.prompt),
          entry.response === '' ? null : h('span', { className: 'dpt-reply' }, entry.response),
          meta,
        ),
      )
    }, (left, right) => (
      left.entry === right.entry
      && left.display === right.display
      && left.active === right.active
      && left.pending === right.pending
      && left.failed === right.failed
      && left.running === right.running
      && left.onJump === right.onJump
    ))

    /**
     * The one status line a Turn row shows, if any.
     * @param {object} entry - ladder entry.
     * @param {boolean} pending - whether its history is loading.
     * @param {boolean} failed - whether loading it failed.
     * @param {boolean} running - whether it is the streaming last Turn.
     * @returns {React.ReactElement | null} the status line.
     */
    function previewRowMeta(entry, pending, failed, running) {
      if (pending) {
        return h('span', { className: 'dpt-meta', 'data-running': 'true' }, h('span', { className: 'dpt-pulse' }), text('previewLoading'))
      }
      if (failed) return h('span', { className: 'dpt-meta' }, text('previewLoadFailed'))
      if (running) {
        return h('span', { className: 'dpt-meta', 'data-running': 'true' }, h('span', { className: 'dpt-pulse' }), text('previewRunning'))
      }
      // Still rendered: the row's status line holds its 16px either way, which is
      // what keeps every row the same height.
      return h('span', { className: 'dpt-meta' })
    }

    /**
     * The preview column itself: a Turn ladder docked inside the conversation
     * content, with the scroll body reserving its width.
     * @param {object} props - the anchor's standard props plus the portal host.
     * @returns {React.ReactElement} the column.
     */
    function ConversationPreviewColumn(props) {
      const { host, sessionId } = props
      const useChat = typeof props.useChat === 'function' ? props.useChat : useNoChat
      const useProjection = typeof props.useProjection === 'function' ? props.useProjection : useNoProjection
      const useSession = typeof props.useSession === 'function' ? props.useSession : useNoSession
      const items = useChat(selectPreviewTurns)
      const outline = useProjection('turnOutline')
      const running = useSession(selectPreviewRunning)
      const firstLoadedSeq = useChat(selectFirstLoadedSeq)
      const lastLoadedSeq = useChat(selectLastLoadedSeq)
      const cache = React.useRef(new Map())
      const [width, setWidth] = React.useState(readPreviewWidth)
      const [collapsed, setCollapsed] = React.useState(() => collapsedStore()?.read() ?? false)
      const [resizing, setResizing] = React.useState(false)
      const [hostWidth, setHostWidth] = React.useState(0)
      const [chatRight, setChatRight] = React.useState(null)
      const [activeTurn, setActiveTurn] = React.useState(null)
      const [widthMode, setWidthMode] = React.useState(readPreviewWidthMode)
      const [pendingTurn, setPendingTurn] = React.useState(null)
      const [failedTurn, setFailedTurn] = React.useState(null)
      const [unavailableTurns, setUnavailableTurns] = React.useState(() => new Set())
      const [hideRevision, setHideRevision] = React.useState(0)
      const widthRef = React.useRef(width)
      widthRef.current = width
      const widthModeRef = React.useRef(widthMode)
      widthModeRef.current = widthMode
      const collapsedRef = React.useRef(false)
      const listRef = React.useRef(null)
      const ticksRef = React.useRef(null)
      const ladderRef = React.useRef(null)
      const ladderInnerRef = React.useRef(null)
      const cursorRef = React.useRef(null)
      /** The Turn the outer layer was based on, with the height it had then. */
      const ladderBaseRef = React.useRef(null)
      const railRef = React.useRef(null)
      /** Latest ladder facts for the wheel listener, which binds once per collapse. */
      const railStateRef = React.useRef({ turns: [], activeTurn: null, jumpTo: null })
      const rowNodes = React.useRef(new Map())
      const scrollerRef = React.useRef(null)
      /**
       * The Turn the reader last picked, updated synchronously: state lags a
       * frame, and a fast wheel would otherwise step from the same stale value
       * twice and drop every notch.
       */
      const selectedTurnRef = React.useRef(null)
      /** The Turn a programmatic jump is scrolling to, and when to stop waiting. */
      const jumpTargetRef = React.useRef(null)
      const jumpDeadlineRef = React.useRef(0)
      const measureRef = React.useRef(null)
      const chatMeasureRef = React.useRef(null)
      const disposedRef = React.useRef(false)
      const dragCleanupRef = React.useRef(null)
      const pendingRef = React.useRef(null)
      const maxWidthRef = React.useRef(440)
      const effectiveWidthRef = React.useRef(320)
      pendingRef.current = pendingTurn

      React.useEffect(() => () => {
        disposedRef.current = true
        dragCleanupRef.current?.()
      }, [])

      React.useEffect(() => {
        const store = collapsedStore()
        if (store === null || typeof store.subscribe !== 'function') return undefined
        return store.subscribe(value => { setCollapsed(value === true) })
      }, [])

      /** Collapse or expand through the shared store, so the header's glyph follows. */
      const setColumnCollapsed = React.useCallback(value => {
        setCollapsed(value)
        const store = collapsedStore()
        if (store !== null && typeof store.write === 'function') store.write(value)
      }, [])

      React.useEffect(() => {
        const listener = changedSession => {
          if (changedSession === sessionId) setHideRevision(current => current + 1)
        }
        hideRuleListeners.add(listener)
        return () => { hideRuleListeners.delete(listener) }
      }, [sessionId])

      const hiddenTurns = hideRules.get(sessionId)?.turns
      const skippedTurns = React.useMemo(() => {
        if ((hiddenTurns === undefined || hiddenTurns.size === 0) && unavailableTurns.size === 0) return undefined
        const skipped = new Set(hiddenTurns ?? [])
        for (const turn of unavailableTurns) skipped.add(turn)
        return skipped
      }, [hiddenTurns, unavailableTurns, hideRevision])
      const turns = React.useMemo(
        () => mergePreviewTurns(items, outline, cache.current, skippedTurns, firstLoadedSeq, lastLoadedSeq),
        [items, outline, skippedTurns, firstLoadedSeq, lastLoadedSeq],
      )
      // A Session with no Turns yet — the blank home, or history still arriving —
      // has no rows to preview, and the column would only take width from the
      // conversation: it stays closed and opens once a Turn arrives.
      const hasTurns = turns.length > 0

      React.useEffect(() => {
        reportClient({
          phase: 'preview',
          component: 'mounted',
          hasChat: typeof props.useChat === 'function',
          hasProjection: typeof props.useProjection === 'function',
          hasSession: typeof props.useSession === 'function',
        })
        const navs = host.querySelectorAll('[data-conversation-scroll] nav[aria-label]')
        reportClient({
          phase: 'preview',
          component: 'rail',
          navs: navs.length,
          hidden: [...navs].every(nav => window.getComputedStyle(nav).display === 'none'),
        })
      }, [])

      React.useEffect(() => {
        try {
          const resetKey = 'dsh-desktop-plus.preview.width-reset'
          if (window.localStorage.getItem(resetKey) === '1') return
          window.localStorage.removeItem('dsh.conversation.contentWidth')
          window.localStorage.setItem(resetKey, '1')
          const target = host.parentElement ?? host
          target.style.removeProperty('--dsh-chat-user-width')
        } catch (_storageUnavailable) {
          // A disabled storage leaves the conversation width as it is.
        }
      }, [])

      React.useEffect(() => {
        if (turns.length > 0) reportClient({ phase: 'preview', component: 'turns', count: turns.length })
      }, [turns.length])

      React.useEffect(() => {
        if (unavailableTurns.size === 0) return
        const loaded = new Set(Array.isArray(items) ? items.map(item => item.turn) : [])
        setUnavailableTurns(current => {
          let changed = false
          const next = new Set(current)
          for (const turn of current) {
            if (loaded.has(turn)) {
              next.delete(turn)
              changed = true
            }
          }
          return changed ? next : current
        })
      }, [items, unavailableTurns.size])

      const composerOverhang = 16
      const gutterStart = chatRight === null ? null : chatRight + composerOverhang + PREVIEW_GUTTER
      const gutterAvailable = gutterStart === null || hostWidth === 0
        ? 0
        : Math.max(0, hostWidth - PREVIEW_GUTTER - gutterStart)
      const overlay = gutterStart !== null
      const naturalMargin = chatRight === null ? 0 : Math.max(0, hostWidth - chatRight)
      // The preview may take room from the chat, but the chat keeps a readable
      // floor; the cap also stops an ultrawide monitor from yielding a giant
      // column.
      const previewMax = Math.max(160, Math.min(1600, hostWidth - 680 - 8))
      const autoWidth = Math.max(160, Math.min(1200, gutterAvailable))
      const effectiveWidth = overlay
        ? (widthMode === 'auto' ? autoWidth : Math.max(160, Math.min(previewMax, width)))
        : width
      maxWidthRef.current = overlay ? previewMax : 440
      effectiveWidthRef.current = effectiveWidth
      const collapsedNow = collapsed
      const renderedWidth = collapsedNow ? PREVIEW_COLLAPSED_WIDTH : effectiveWidth
      const padRight = renderedWidth + 8
      collapsedRef.current = collapsedNow

      React.useEffect(() => {
        if (hostWidth === 0) return
        reportClient({
          phase: 'preview',
          component: 'layout-overlay',
          hostWidth,
          width,
          effectiveWidth,
          widthMode,
          previewMax,
          padRight,
          naturalMargin,
          chatRight,
          gutterAvailable,
          collapsed: collapsedNow,
        })
      }, [hostWidth, width, effectiveWidth, chatRight, gutterAvailable, collapsedNow])

      React.useLayoutEffect(() => {
        if (host === null) return undefined
        if (!hasTurns) {
          delete host.dataset.dshDesktopPlusPreview
          delete host.dataset.dptMode
          host.style.removeProperty('--dpt-preview-width')
          host.style.removeProperty('--dpt-preview-gap')
          host.style.removeProperty('--dpt-pad-right')
          host.style.removeProperty('--dpt-pad-shift')
          return undefined
        }
        host.dataset.dshDesktopPlusPreview = 'on'
        host.dataset.dptMode = 'overlay'
        host.style.setProperty('--dpt-preview-width', renderedWidth + 'px')
        host.style.setProperty('--dpt-preview-gap', PREVIEW_GUTTER + 'px')
        host.style.setProperty('--dpt-pad-right', padRight + 'px')
        // Half the padding: how far the re-centered transcript moves left, which
        // the host's left width handle has to follow to stay out of the column.
        host.style.setProperty('--dpt-pad-shift', padRight / 2 + 'px')
        return () => {
          delete host.dataset.dshDesktopPlusPreview
          delete host.dataset.dptMode
          host.style.removeProperty('--dpt-preview-width')
          host.style.removeProperty('--dpt-preview-gap')
          host.style.removeProperty('--dpt-pad-right')
          host.style.removeProperty('--dpt-pad-shift')
        }
      }, [host, renderedWidth, padRight, hasTurns])

      React.useLayoutEffect(() => {
        if (host === null) return undefined
        const update = () => { setHostWidth(host.clientWidth) }
        update()
        if (typeof ResizeObserver !== 'function') return undefined
        const observer = new ResizeObserver(update)
        observer.observe(host)
        return () => { observer.disconnect() }
      }, [host])

      React.useLayoutEffect(() => {
        if (host === null) return undefined
        let frame = 0
        const measure = () => {
          frame = 0
          const column = host.querySelector('[data-chat-flow]')
          if (column === null) {
            setChatRight(null)
            return
          }
          const computedMax = Number.parseFloat(window.getComputedStyle(column).maxWidth)
          const naturalWidth = Number.isFinite(computedMax) && computedMax > 0
            ? Math.min(computedMax, host.clientWidth)
            : column.getBoundingClientRect().width
          const next = Math.round((host.clientWidth + naturalWidth) / 2)
          setChatRight(current => (current === next ? current : next))
        }
        const schedule = () => {
          if (frame === 0) frame = requestAnimationFrame(measure)
        }
        chatMeasureRef.current = measure
        measure()
        schedule()
        const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
        if (resize !== null) {
          resize.observe(host)
          const scrollBody = host.querySelector('[data-conversation-scroll]')
          if (scrollBody !== null) resize.observe(scrollBody, { box: 'content-box' })
        }
        const mutation = typeof MutationObserver === 'function'
          ? new MutationObserver(schedule)
          : null
        if (mutation !== null) mutation.observe(host, { childList: true, subtree: true })
        return () => {
          if (frame !== 0) cancelAnimationFrame(frame)
          if (resize !== null) resize.disconnect()
          if (mutation !== null) mutation.disconnect()
          chatMeasureRef.current = null
        }
      }, [host])

      React.useLayoutEffect(() => {
        chatMeasureRef.current?.()
      }, [renderedWidth, hostWidth])

      // The scroll port arrives with the transcript: a screen with no Turn yet is
      // drawn without one, and the port shows up with the first. Binding it once
      // would leave the column watching a node that never existed — no scroll
      // events, no rows, and a cursor that marks nothing until the reader happens
      // to scroll. So the binding follows the host: it attaches when the port
      // shows up, re-attaches if the product replaces it, and re-measures whenever
      // the transcript grows under it.
      React.useEffect(() => {
        if (host === null) return undefined
        let frame = 0
        let bound = null
        const measure = () => {
          frame = 0
          if (bound === null) return
          const threshold = bound.getBoundingClientRect().top + 80
          let active = null
          let firstTurn = null
          const rows = bound.querySelectorAll('[data-chat-turn]')
          for (const row of rows) {
            if (row.offsetParent === null) continue
            const box = row.getBoundingClientRect()
            if (box.height === 0) continue
            const turn = Number(row.getAttribute('data-chat-turn'))
            if (!Number.isSafeInteger(turn)) continue
            if (firstTurn === null) firstTurn = turn
            if (box.top <= threshold) {
              active = turn
            } else if (active !== null) {
              break
            }
          }
          const resolved = active ?? firstTurn
          if (resolved === null) return
          // A jump owns the cursor until the smooth scroll lands on the Turn it
          // was sent to: following the scroll while it flies past would animate
          // the ladder backwards and forwards under the pointer.
          const target = jumpTargetRef.current
          if (target !== null) {
            if (resolved !== target && Date.now() < jumpDeadlineRef.current) return
            jumpTargetRef.current = null
          }
          selectedTurnRef.current = resolved
          setActiveTurn(current => (current === resolved ? current : resolved))
        }
        const schedule = () => {
          if (frame === 0) frame = requestAnimationFrame(measure)
        }
        const onScroll = () => schedule()
        const unbind = () => {
          if (bound === null) return
          bound.removeEventListener('scroll', onScroll)
          bound = null
          scrollerRef.current = null
          measureRef.current = null
        }
        const bind = () => {
          const next = host.querySelector('[data-conversation-scroll]')
          if (next === bound) return
          unbind()
          if (next === null) return
          bound = next
          scrollerRef.current = next
          measureRef.current = measure
          next.addEventListener('scroll', onScroll, { passive: true })
          schedule()
        }
        // One observer does both jobs: it re-binds a port that appeared or was
        // replaced, and it re-measures when Turns finish rendering after the
        // first frame (restored history, a loaded window, the first reply).
        const watcher = typeof MutationObserver === 'function'
          ? new MutationObserver(() => {
            if (bound === null || !bound.isConnected) bind()
            schedule()
          })
          : null
        if (watcher !== null) watcher.observe(host, { childList: true, subtree: true })
        bind()
        return () => {
          if (watcher !== null) watcher.disconnect()
          unbind()
          if (frame !== 0) cancelAnimationFrame(frame)
        }
      }, [host])

      React.useEffect(() => {
        measureRef.current?.()
      }, [turns.length])

      // The expanded column uses the rail's model: the row you are on is pinned
      // to the list's centre line and the ladder slides under it. Row heights
      // vary (two lines of prompt, two of reply, an optional status line), so the
      // shift is read off the active row's own box, which needs no index. Layout
      // effect so the frame after a jump is already centred.
      React.useLayoutEffect(() => {
        if (collapsedNow) return
        const ladder = ladderRef.current
        const inner = ladderInnerRef.current
        if (ladder === null || inner === null || activeTurn === null) return
        const row = rowNodes.current.get(String(activeTurn))
        if (row === undefined || typeof row.offsetTop !== 'number') return
        const height = row.offsetHeight
        const list = listRef.current
        const anchor = list === null ? 0 : list.clientHeight * PREVIEW_ANCHOR
        const cursor = cursorRef.current
        // Whole pixels only: a half-pixel offset rasterises the text on a blurry
        // edge, and it comes for free from a percentage centre on an odd height.
        if (cursor !== null) cursor.style.setProperty('--dpt-cursor-height', Math.round(height) + 'px')
        const base = ladderBaseRef.current
        // Two layers, because the two quantities move for different reasons: the
        // outer one puts the row's TOP on the centre line and only changes when
        // the Turn, the column width or the list height does (so its transition
        // is the slide), and the inner one lifts the row by half its own height —
        // the half a streaming reply keeps growing, applied with no transition.
        const stale = base === null || base.turn !== activeTurn || base.width !== renderedWidth
          || base.offset !== row.offsetTop || base.anchor !== anchor
        if (stale) {
          ladderBaseRef.current = { turn: activeTurn, width: renderedWidth, offset: row.offsetTop, anchor }
          ladder.style.setProperty('--dpt-ladder-shift', Math.round(anchor - row.offsetTop) + 'px')
        }
        inner.style.setProperty('--dpt-ladder-center', Math.round(-height / 2) + 'px')
      }, [activeTurn, turns, renderedWidth, collapsedNow])

      // The rail's cursor is fixed at the strip's vertical centre, so the ladder
      // is what moves: shift it by the selected Turn's own offset and that mark
      // effect, so the first collapsed frame lands centred.
      React.useLayoutEffect(() => {
        if (!collapsedNow) return
        const ticks = ticksRef.current
        if (ticks === null) return
        const index = turns.findIndex(entry => entry.turn === activeTurn)
        const rail = ticks.parentElement
        const anchor = (rail === null ? 0 : rail.clientHeight) * PREVIEW_ANCHOR
        const shift = index < 0 ? 0 : anchor - (index * PREVIEW_TICK_PITCH + PREVIEW_TICK_PITCH / 2)
        // Whole pixels: a half-pixel offset blurs the bars the same way it blurs
        // the rows' text.
        ticks.style.setProperty('--dpt-tick-shift', Math.round(shift) + 'px')
      }, [activeTurn, collapsedNow, turns])

      const registerRow = React.useCallback((turn, node) => {
        const key = String(turn)
        if (node === null) rowNodes.current.delete(key)
        else rowNodes.current.set(key, node)
      }, [])

      const jumpTo = React.useCallback(async entry => {
        if (pendingRef.current !== null) return
        const scroller = scrollerRef.current ?? host.querySelector('[data-conversation-scroll]')
        if (scroller === null) return
        selectedTurnRef.current = entry.turn
        jumpTargetRef.current = entry.turn
        jumpDeadlineRef.current = Date.now() + 1500
        setActiveTurn(entry.turn)
        setFailedTurn(current => (current === entry.turn ? null : current))
        const find = () => {
          const selector = '[data-chat-turn=' + cssString(String(entry.turn)) + ']'
          for (const node of scroller.querySelectorAll(selector)) {
            if (node.offsetParent !== null && node.getBoundingClientRect().height > 0) return node
          }
          return null
        }
        let target = find()
        if (target === null && entry.loaded === false && Number.isSafeInteger(entry.seq)) {
          const sessions = clientContext?.get?.('sessions')
          const binding = sessions?.binding?.(sessionId)
          const session = binding?.session
          if (session === undefined || typeof session.loadThrough !== 'function') {
            setFailedTurn(entry.turn)
            return
          }
          setPendingTurn(entry.turn)
          setFailedTurn(null)
          try {
            const loaded = await Promise.race([
              session.loadThrough(entry.seq).then(() => true),
              new Promise(resolve => { window.setTimeout(() => { resolve(false) }, 10000) }),
            ])
            if (loaded === false) {
              if (disposedRef.current) return
              setPendingTurn(null)
              setFailedTurn(entry.turn)
              return
            }
          } catch (_loadFailed) {
            if (disposedRef.current) return
            setPendingTurn(null)
            setFailedTurn(entry.turn)
            return
          }
          const deadline = Date.now() + 1500
          while (target === null && !disposedRef.current && Date.now() < deadline) {
            await new Promise(resolve => { window.setTimeout(resolve, 40) })
            target = find()
          }
          if (disposedRef.current) return
          setPendingTurn(null)
          if (target === null) {
            setUnavailableTurns(current => {
              if (current.has(entry.turn)) return current
              const next = new Set(current)
              next.add(entry.turn)
              return next
            })
            return
          }
        }
        if (target === null) {
          setUnavailableTurns(current => {
            if (current.has(entry.turn)) return current
            const next = new Set(current)
            next.add(entry.turn)
            return next
          })
          return
        }
        if (disposedRef.current) return
        const top = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 16
        // Straight there: the transcript holds still, so the row the reader picked
        // is on screen before the next frame.
        scroller.scrollTo({ top, behavior: 'auto' })
        target.setAttribute('data-dsh-desktop-plus-preview-flash', '')
        window.setTimeout(() => {
          if (target.isConnected) target.removeAttribute('data-dsh-desktop-plus-preview-flash')
        }, 900)
      }, [host, sessionId])

      railStateRef.current = { turns, activeTurn, jumpTo }

      /**
       * Move the selection by whole Turns — one wheel notch, one arrow key.
       * Reads the synchronous pick, so a burst of gestures always steps from the
       * freshest render.
       * @param {number} delta - +1 or -1.
       */
      const stepSelection = React.useCallback(delta => {
        const state = railStateRef.current
        if (state.turns.length === 0) return
        const picked = selectedTurnRef.current ?? state.activeTurn
        const current = state.turns.findIndex(entry => entry.turn === picked)
        const index = Math.max(0, Math.min(state.turns.length - 1, (current < 0 ? 0 : current) + delta))
        const next = state.turns[index]
        if (next === undefined || next.turn === picked) return
        selectedTurnRef.current = next.turn
        if (typeof state.jumpTo === 'function') void state.jumpTo(next)
      }, [])

      const onRailKeyDown = React.useCallback(event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        stepSelection(event.key === 'ArrowDown' ? 1 : -1)
      }, [stepSelection])

      /**
       * Wheel and click both pick a Turn on the collapsed rail, and the rail stays
       * put under both. The listener needs `passive: false` so the wheel leaves the
       * transcript behind the strip alone — something React's synthetic handler
       * leaves out of reach — so it is bound by hand and reads live state through a
       * ref.
       */
      React.useEffect(() => {
        const node = collapsedNow ? railRef.current : listRef.current
        if (node === null || typeof node.addEventListener !== 'function') return undefined
        // Every wheel event picks its own step, straight from the delta: direction
        // alone decides it, so the list keeps up with the hand and a trackpad's
        // momentum walks several Turns in a row.
        const onWheel = event => {
          const state = railStateRef.current
          if (state.turns.length === 0) return
          // Ctrl/⌘-wheel belongs to the browser's zoom, so the rail leaves it alone.
          if (event.ctrlKey || event.metaKey) return
          event.preventDefault()
          if (event.deltaY === 0) return
          stepSelection(event.deltaY > 0 ? 1 : -1)
        }
        node.addEventListener('wheel', onWheel, { passive: false })
        return () => { node.removeEventListener('wheel', onWheel) }
      }, [collapsedNow])

      const onResizeStart = React.useCallback(event => {
        if (event.button !== 0) return
        dragCleanupRef.current?.()
        const handle = event.currentTarget
        const startX = event.clientX
        const wasCollapsed = collapsedRef.current
        const startWidth = wasCollapsed ? PREVIEW_COLLAPSED_WIDTH : effectiveWidthRef.current
        if (wasCollapsed) {
          collapsedRef.current = false
          setColumnCollapsed(false)
          widthRef.current = PREVIEW_COLLAPSED_WIDTH
          setWidth(PREVIEW_COLLAPSED_WIDTH)
        }
        const previousUserSelect = document.body.style.userSelect
        document.body.style.userSelect = 'none'
        handle.dataset.dragging = 'true'
        setResizing(true)
        const move = moveEvent => {
          const next = clampPreviewWidth(startWidth + (startX - moveEvent.clientX), maxWidthRef.current)
          if (next === startWidth && widthModeRef.current === 'auto') return
          widthRef.current = next
          setWidth(next)
          if (widthModeRef.current !== 'manual') {
            widthModeRef.current = 'manual'
            setWidthMode('manual')
            storePreview(PREVIEW_WIDTH_MODE_KEY, 'manual')
          }
        }
        const teardown = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', finish)
          window.removeEventListener('pointercancel', finish)
          delete handle.dataset.dragging
          document.body.style.userSelect = previousUserSelect
        }
        const finish = () => {
          teardown()
          dragCleanupRef.current = null
          setResizing(false)
          storePreview(PREVIEW_WIDTH_KEY, widthRef.current)
        }
        dragCleanupRef.current = teardown
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', finish)
        window.addEventListener('pointercancel', finish)
      }, [])

      const onResizeKeyDown = React.useCallback(event => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        if (collapsedRef.current) {
          collapsedRef.current = false
          setColumnCollapsed(false)
          widthRef.current = PREVIEW_COLLAPSED_WIDTH
          setWidth(PREVIEW_COLLAPSED_WIDTH)
        }
        const startWidth = effectiveWidthRef.current
        const next = clampPreviewWidth(
          startWidth + (event.key === 'ArrowLeft' ? 16 : -16),
          maxWidthRef.current,
        )
        if (next === startWidth && widthModeRef.current === 'auto') return
        widthRef.current = next
        setWidth(next)
        if (widthModeRef.current !== 'manual') {
          widthModeRef.current = 'manual'
          setWidthMode('manual')
          storePreview(PREVIEW_WIDTH_MODE_KEY, 'manual')
        }
        storePreview(PREVIEW_WIDTH_KEY, next)
      }, [])

      const resetWidth = React.useCallback(() => {
        widthModeRef.current = 'auto'
        setWidthMode('auto')
        storePreview(PREVIEW_WIDTH_MODE_KEY, 'auto')
      }, [])

      if (!hasTurns) return null

      const rows = turns.map((entry, index) => h(PreviewTurnRow, {
        key: entry.turn,
        entry,
        display: index + 1,
        active: activeTurn === entry.turn,
        pending: pendingTurn === entry.turn,
        failed: failedTurn === entry.turn,
        running: running && index === turns.length - 1,
        onJump: jumpTo,
        registerRow,
      }))

      return h(
        'div',
        {
          className: 'dpt-preview',
          role: 'region',
          'aria-label': text('previewTitle'),
          'data-collapsed': collapsedNow ? 'true' : 'false',
          'data-resizing': resizing ? 'true' : undefined,
        },
        h(
          'div',
          { className: 'dpt-list', ref: listRef, 'aria-label': text('previewList') },
          h('div', { className: 'dpt-cursor', ref: cursorRef, 'aria-hidden': 'true' }),
          turns.length === 0
            ? h('div', { className: 'dpt-empty' }, text('previewEmpty'))
            : h('div', {
              className: 'dpt-ladder',
              ref: ladderRef,
              'data-single': turns.length === 1 ? 'true' : undefined,
              onKeyDown: onRailKeyDown,
            },
            h('div', { className: 'dpt-ladder-inner', ref: ladderInnerRef }, rows)),
        ),
        h(
          'div',
          {
            className: 'dpt-rail',
            ref: railRef,
            'aria-label': text('previewRail'),
            title: text('previewRail'),
          },
          h('div', { className: 'dpt-cursor', 'aria-hidden': 'true' }),
          h(
            'div',
            { className: 'dpt-ticks', ref: ticksRef, onKeyDown: onRailKeyDown },
            turns.map((entry, index) => h('button', {
              key: entry.turn,
              type: 'button',
              className: 'dpt-tick',
              'data-active': activeTurn === entry.turn ? 'true' : 'false',
              title: text('previewJump', { turn: index + 1 }),
              'aria-label': text('previewJump', { turn: index + 1 }),
              onClick: () => { void jumpTo(entry) },
            })),
          ),
        ),
        h('div', {
          className: 'dpt-resize',
          title: text('previewResize'),
          role: 'separator',
          'aria-orientation': 'vertical',
          'aria-label': text('previewResize'),
          tabIndex: 0,
          onPointerDown: onResizeStart,
          onKeyDown: onResizeKeyDown,
          onDoubleClick: resetWidth,
        }),
      )
    }

    /**
     * Session-scoped anchor that mounts the preview column into the
     * conversation content beside it.
     *
     * In the single screen the seat lives in the header utilities and the column
     * mounts into the one content box. In a split every pane carries its own
     * seat (`paneId` prop, rendered by the split workspace with that pane's
     * Session), and the column mounts into that pane's content box, so every
     * pane shows the preview of its own Session. While the split host is
     * present the header seat stays out instead of mounting a second column.
     */
    function ConversationPreviewAnchor(props) {
      const sessionId = props.sessionId
      const paneId = typeof props.paneId === 'string' && props.paneId !== '' ? props.paneId : null
      const [host, setHost] = React.useState(null)

      React.useEffect(() => {
        if (typeof document === 'undefined' || sessionId === undefined) {
          setHost(null)
          return undefined
        }
        let cancelled = false
        let found = false
        let frame = 0
        let observer = null
        let missingTimer = 0
        const selector = '[data-conversation-content][data-conversation-session=' + cssString(sessionId) + ']'
        /**
         * The split workspace's own root marker, set synchronously with every
         * layout change. It is true before the panes host node is attached, so the
         * header seat never grabs the hidden outer content box during a focus
         * switch and leaves a second column over the panes.
         */
        const splitActive = () => document.documentElement.hasAttribute('data-dsh-plus-split-active')
        /** Whether the header seat must stand down because the panes own the columns. */
        const splitOwns = () => paneId === null && splitActive()
        const pick = () => {
          if (paneId !== null) {
            const pane = document.querySelector('[data-dsh-plus-group=' + cssString(paneId) + ']')
            return pane === null ? null : pane.querySelector(selector)
          }
          if (splitActive()) return null
          const nodes = [...document.querySelectorAll(selector)]
            .filter(node => node.closest('[data-dsh-plus-panes]') === null)
          return nodes.length > 0 ? nodes[nodes.length - 1] : null
        }
        const sync = () => {
          if (cancelled) return false
          const node = pick()
          if (node === null) {
            setHost(null)
            return false
          }
          if (!found) {
            found = true
            reportClient({ phase: 'preview', component: 'host-found' })
          }
          setHost(previous => previous === node ? previous : node)
          return true
        }
        const find = () => sync()
        const onLayout = () => {
          if (cancelled || frame !== 0) return
          frame = requestAnimationFrame(() => {
            frame = 0
            if (!cancelled) sync()
          })
        }
        window.addEventListener('dsh-desktop-plus:layout', onLayout)
        const markerObserver = typeof MutationObserver === 'function'
          ? new MutationObserver(() => { onLayout() })
          : null
        if (markerObserver !== null) {
          markerObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['data-dsh-plus-split-active'],
          })
        }
        if (!find() && !splitOwns()) {
          frame = requestAnimationFrame(() => {
            frame = 0
            if (cancelled || find() || splitOwns()) return
            observer = new MutationObserver(() => {
              if (splitOwns()) {
                setHost(null)
                if (observer !== null) { observer.disconnect(); observer = null }
                return
              }
              if (find() && observer !== null) {
                observer.disconnect()
                observer = null
              }
            })
            observer.observe(document.body, { childList: true, subtree: true })
          })
        }
        missingTimer = window.setTimeout(() => {
          if (!cancelled && !found && !splitOwns()) reportClient({ phase: 'preview', component: 'host-missing' })
        }, 2500)
        return () => {
          cancelled = true
          window.removeEventListener('dsh-desktop-plus:layout', onLayout)
          if (markerObserver !== null) markerObserver.disconnect()
          if (missingTimer !== 0) window.clearTimeout(missingTimer)
          if (frame !== 0) cancelAnimationFrame(frame)
          if (observer !== null) observer.disconnect()
          setHost(null)
        }
      }, [sessionId, paneId])

      if (host === null) return null
      const dom = reactDOM()
      if (dom === null) return null
      return dom.createPortal(
        h(ConversationPreviewColumn, {
          key: sessionId,
          host,
          sessionId,
          useChat: props.useChat,
          useProjection: props.useProjection,
          useSession: props.useSession,
        }),
        host,
      )
    }

    /**
     * Contain a preview failure to the column.
     *
     * The column reads Host-owned standard props and DOM anchors; if a future
     * build changes either, the conversation keeps rendering while the column
     * steps out.
     */
    class ConversationPreviewBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      /** @returns {object} the failed state after a render error. */
      static getDerivedStateFromError() {
        return { failed: true }
      }

      /**
       * Report the caught error once; the Host exposes it from `/dsh-desktop-plus/info`.
       * @param {unknown} error - the render or lifecycle error.
       */
      componentDidCatch(error) {
        reportClient({ phase: 'preview', component: 'failed', error: String(error?.stack ?? error) })
      }

      /** @returns {React.ReactNode} the child tree, or nothing after a failure. */
      render() {
        return this.state.failed ? null : this.props.children
      }
    }

    /**
     * The registered slot entry: the anchor inside an error boundary.
     * @param {object} props - the session-scoped standard props.
     * @returns {React.ReactElement} the boundary and anchor.
     */
    function ConversationPreviewSlot(props) {
      return h(ConversationPreviewBoundary, null, h(ConversationPreviewAnchor, props))
    }

    /** Session-scoped pane utility seat declared by the split workspace. */
    const PANE_UTILITY_SLOT = 'plus.split.pane.utility'

    /**
     * Register the column's header-utility seat and the split panes' utility seat.
     * @param {object} ctx - the plugin context.
     * @param {object} rt - the shared runtime from the entry.
     */
    function mount(ctx, rt) {
      runtime = rt
      clientContext = rt.getContext()
      hideRules = rt.hideRules
      hideRuleListeners = rt.hideRuleListeners
      rt.ensureCss('preview', PREVIEW_CSS)
      rt.mountSlot('conversation.session.header.utilities', () =>
        ctx.slots.register(
          { name: 'conversation.session.header.utilities', id: 'dsh-desktop-plus-preview', order: 60 },
          ConversationPreviewSlot,
        ),
      )
      // Every split pane owns a session-scoped seat of its own, so each pane
      // renders the preview column for its own Session, focused or not.
      rt.mountSlot(PANE_UTILITY_SLOT, () =>
        ctx.slots.register(
          { name: PANE_UTILITY_SLOT, id: 'dsh-desktop-plus-preview', order: 60 },
          ConversationPreviewSlot,
        ),
      )
    }

    return { mount }
  },
})
