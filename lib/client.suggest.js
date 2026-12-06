/**
 * Web client chunk: the candidate replies an agent offers, under the answer they answer.
 *
 * Loaded by `lib/client.js` through `require.async('./client.suggest.js')`.
 *
 * The rows live in `conversation.chat.turnTail`, the closing turn's extension
 * list, so a candidate set sits directly under the answer it belongs to and
 * above that turn's copy/branch row. That placement is what makes the set a
 * record instead of an overlay: every turn keeps its own rows for as long as the
 * Session is open, the chosen candidate stays marked after the click, and a set
 * nobody answered keeps showing as un-chosen — still clickable, because a
 * candidate passed over once can be taken up later.
 *
 * Nothing here invents state. The Host projection folds each offer into the log
 * and derives the choice from the next human message, so a reload, a fork or a
 * second window all show the same rows and the same marks.
 *
 * Clicking writes the text into the composer and submits it through the
 * composer's own `inputActions`, so busy entering, queueing and command
 * arbitration behave exactly as if the user had typed and pressed Enter.
 *
 * @module dsh-desktop-plus/client.suggest
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.suggest.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    let runtime = null
    const text = (key, values) => runtime.text(key, values)
    const reportClient = payload => runtime.reportClient(payload)

    /** Must match `SUGGEST_REPLIES_PROJECTION` in the Host half. */
    const PROJECTION = 'desktopPlusSuggestReplies'

    /** Shortcut slots: one per candidate the Host may offer (its own ceiling). */
    const SHORTCUT_SLOTS = 5

    /**
     * Profiles this command declares a default for; an omitted one is unbound.
     *
     * `web:linux` is deliberately absent: Web/Linux only admits `primary+/`,
     * `primary+shift+,` and `primary+shift+.`, and registering a rejected default
     * throws for every platform at once. Web on Windows/macOS does admit a
     * two-modifier combination, so Shift rides along there instead.
     */
    const PROFILES = ['desktop:macos', 'desktop:windows', 'desktop:linux', 'web:macos', 'web:windows']

    /** Stable empty list, so the shortcut effect does not rerun on every render. */
    const NO_OPTIONS = []

    /**
     * The rows a shortcut can reach: only the Session's newest offer, and only
     * while it is still un-answered. Older sets stay clickable with the mouse,
     * but the keyboard always means the set the answer just produced.
     * @type {{sessionId: string, turn: number, options: readonly object[], locked: boolean, send: ((index: number) => boolean) | null}}
     */
    const EMPTY_DECK = { sessionId: '', turn: -1, options: NO_OPTIONS, locked: true, send: null }
    let deck = EMPTY_DECK

    /** The shortcut service, when this deployment has one. */
    let shortcuts = null

    /** Static CSS, installed once per page. */
    const SUGGEST_CSS = [
      '[data-dsh-desktop-plus="suggest"]{display:flex;flex-direction:column;gap:1px;margin:2px 0 4px;min-width:0}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-head{display:flex;align-items:baseline;gap:8px;padding:0 8px 2px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-status{margin-left:auto}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-list{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row{display:flex;align-items:flex-start;gap:8px;width:100%;min-width:0;padding:6px 10px 6px 6px;border:.5px solid transparent;border-radius:var(--dsw-radius-md);background:0 0;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-inert="0"]:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-inert="1"]{cursor:default}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-rec="1"],[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-chosen="1"]{background:var(--dsw-alias-state-business-tertiary);border-color:var(--dsw-alias-state-business-primary)}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-chosen="1"]{cursor:default}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-num{display:grid;place-items:center;flex:0 0 18px;width:18px;height:18px;margin-top:2px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;line-height:18px}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-rec="1"] .dsp-suggest-num,[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-chosen="1"] .dsp-suggest-num{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-on-color)}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-copy{display:flex;flex:1;flex-direction:column;min-width:0}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-label{font-size:13px;line-height:20px;overflow-wrap:anywhere}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-desc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-row[data-inert="1"] .dsp-suggest-label{color:var(--dsw-alias-label-secondary)}',
      '[data-dsh-desktop-plus="suggest"] .dsp-suggest-key{flex:none;margin-top:2px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-family:var(--dsh-code-font-family,ui-monospace,SFMono-Regular,Consolas,monospace);white-space:nowrap}',
    ].join('')

    /**
     * Install this chunk's stylesheet once.
     * @returns {HTMLStyleElement | null} the element, or null without a document.
     */
    function ensureCss() {
      if (typeof document === 'undefined') return null
      const key = 'dsh-desktop-plus/suggest'
      const existing = document.querySelector('style[data-plugin-css="' + key + '"]')
      const tag = existing !== null ? existing : document.createElement('style')
      tag.dataset.plugin = 'dsh-desktop-plus'
      tag.dataset.pluginCss = key
      tag.textContent = SUGGEST_CSS
      if (existing === null) document.head.appendChild(tag)
      return tag
    }

    /**
     * Read the effective keys of one command, as the shortcut reference shows them.
     * @param {number} index - one-based candidate slot.
     * @returns {string} the keycap text, or an empty string without a binding.
     */
    function effectiveKeys(index) {
      const id = 'suggestReplies.' + index
      try {
        const entries = shortcuts?.catalog?.getSnapshot?.() ?? []
        const entry = Array.isArray(entries) ? entries.find(item => String(item?.id) === id) : undefined
        const keys = entry?.keys
        // The service already inserts `+` entries between modifiers on Windows
        // (['Ctrl', '+', '1']) and uses symbols elsewhere (['⌘', '1']), so joining
        // with a separator again would print "Ctrl + + + 1".
        return Array.isArray(keys) && keys.length > 0 ? keys.join(' ').replace(/\s+/gu, ' ').trim() : ''
      } catch {
        return ''
      }
    }

    /**
     * The default combination for one slot: the primary modifier plus a digit on
     * Desktop, plus Shift on Web where `primary+digit` switches browser tabs
     * before any page handler sees it.
     * @param {number} index - one-based candidate slot.
     * @param {string} profile - shortcut profile name.
     * @returns {{code: string, modifiers: string[]}} the binding.
     */
    function defaultBinding(index, profile) {
      const web = profile.startsWith('web')
      return { code: 'Digit' + index, modifiers: web ? ['primary', 'shift'] : ['primary'] }
    }

    /**
     * One row: marker, label, optional second line, and the slot's shortcut.
     * The marker is the slot number while the set is still open, and a check once
     * that candidate is the one the user answered with.
     * @param {object} props - row values and callbacks.
     * @returns {object} the element.
     */
    function SuggestionRow(props) {
      const option = props.option
      const inert = props.inert
      return h(
        'button',
        {
          type: 'button',
          className: 'dsp-suggest-row',
          'data-inert': inert ? '1' : '0',
          'data-rec': option.recommended === true ? '1' : '0',
          'data-chosen': props.chosen ? '1' : '0',
          'aria-disabled': inert ? 'true' : undefined,
          'aria-label': option.description === '' ? option.text : option.text + '，' + option.description,
          title: props.title,
          'data-dsh-desktop-plus-suggest-row': String(props.index),
          onClick: inert ? undefined : props.onClick,
        },
        h('span', { className: 'dsp-suggest-num', 'aria-hidden': 'true' }, props.chosen ? '✓' : String(props.index)),
        h(
          'span',
          { className: 'dsp-suggest-copy' },
          h('span', { className: 'dsp-suggest-label' }, option.text),
          option.description === '' ? null : h('span', { className: 'dsp-suggest-desc' }, option.description),
        ),
        props.keys === '' ? null : h('span', { className: 'dsp-suggest-key', 'aria-hidden': 'true' }, props.keys),
      )
    }

    /**
     * The candidate rows of one completed turn, or nothing at all.
     *
     * Every turn renders its own set. A set stays clickable until it records a
     * choice, whether that choice arrives now or several turns later; a set that
     * already recorded one shows which candidate it was. The Host projection is
     * the only source — this component owns no selection state it could
     * disagree with.
     * @param {object} props - standard Session slot props plus `turn`.
     * @returns {object | null} the element.
     */
    function SuggestRepliesTail(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const offered = props?.useProjection?.(PROJECTION)
      const offers = Array.isArray(offered) ? offered : NO_OPTIONS
      const turnNumber = typeof props?.turn?.turn === 'number' ? props.turn.turn : -1
      const offer = turnNumber < 0
        ? undefined
        : offers.find(entry => entry !== null && typeof entry === 'object' && entry.turn === turnNumber)
      const newest = offers.length === 0 ? undefined : offers[offers.length - 1]

      // The Session-scope input face is a stable prop, so these two selectors keep
      // one call order for the life of the row set.
      const useInputState = typeof props?.useInput === 'function' ? props.useInput : null
      const phase = useInputState === null ? 'plain' : useInputState(state => (typeof state?.phase === 'string' ? state.phase : 'plain'))
      const draft = useInputState === null ? '' : useInputState(state => (typeof state?.draft === 'string' ? state.draft : ''))

      /** The click this page just made, shown until the Host projection records it. */
      const [clicked, setClicked] = React.useState(null)
      const [busy, setBusy] = React.useState(false)

      // A different set is a different control: an in-flight flag belongs to the
      // set that set it, never to the one that replaces it.
      React.useEffect(() => {
        setBusy(false)
      }, [turnNumber, offer === undefined ? -1 : offer.chosen])

      /**
       * Whether this set had a recorded answer at any point. A retraction takes
       * an answer back, and this page's own optimistic mark has to go with it —
       * otherwise the check would outlive the message that earned it.
       */
      const wasSettled = React.useRef(false)
      React.useEffect(() => {
        if (offer === undefined) {
          wasSettled.current = false
          return
        }
        if (offer.settled === true) {
          wasSettled.current = true
          return
        }
        if (!wasSettled.current) return
        wasSettled.current = false
        setClicked(null)
      }, [offer])

      const recorded = offer !== undefined && offer.chosen >= 0 ? offer.chosen : -1
      const pendingIndex = clicked !== null && offer !== undefined && clicked.turn === offer.turn ? clicked.index : -1
      const chosen = recorded >= 0 ? recorded : pendingIndex
      const mode = recorded >= 0 ? 'sent' : (clicked !== null && offer !== undefined && clicked.turn === offer.turn ? clicked.mode : '')
      // `live` is about the shortcut deck alone: only the newest unanswered set
      // can answer for the keyboard. Clicking is wider, see `interactive`.
      const live = offer !== undefined && newest !== undefined && offer.turn === newest.turn
        && offer.settled !== true && chosen < 0
      const locked = phase !== 'plain'
      // Any set the user has not answered yet stays clickable — including an old
      // one, because passing a candidate over once is not a decision they cannot
      // revisit. Only a set that already recorded a choice is a record.
      const interactive = offer !== undefined && chosen < 0 && !locked && !busy

      /** Latest values for the callbacks the shortcut deck reaches outside render. */
      const latest = React.useRef({ actions: props?.inputActions, draft: '', insertOnly: false })
      React.useEffect(() => {
        latest.current = { actions: props?.inputActions, draft, insertOnly: offer !== undefined && offer.insertOnly === true }
      })
      const activeRef = React.useRef(false)
      activeRef.current = interactive

      /**
       * Send (or, when asked to only insert, put) one candidate into the composer.
       * @param {object} option - the candidate.
       * @returns {'sent' | 'inserted' | false} what the composer did with it.
       */
      const sendCandidate = React.useCallback((option) => {
        const current = latest.current
        const actions = current.actions
        if (typeof actions?.setDraft !== 'function' || typeof actions?.submit !== 'function') return false
        const typed = typeof current.draft === 'string' ? current.draft : ''
        try {
          if (current.insertOnly === true) {
            const span = typeof actions.captureInsertion === 'function' ? actions.captureInsertion() : undefined
            if (span !== undefined && typeof actions.insertText === 'function' && actions.insertText(option.text, span) === true) return 'inserted'
            actions.setDraft(option.text)
            return 'inserted'
          }
          if (typed.trim() !== '') {
            // Never clobber words the user is already writing: insert at the caret.
            const span = typeof actions.captureInsertion === 'function' ? actions.captureInsertion() : undefined
            if (span !== undefined && typeof actions.insertText === 'function' && actions.insertText(option.text, span) === true) return 'inserted'
            actions.setDraft(option.text)
            return false
          }
          actions.setDraft(option.text)
          actions.submit()
          return 'sent'
        } catch (error) {
          reportClient({ phase: 'render', component: 'suggest-replies/send-failed', error: String(error?.message ?? error) })
          return false
        }
      }, [])

      /**
       * Roll back to the number the Host knows: the click that failed must not
       * leave a check mark behind, and a new set starts with no mark at all.
       * @returns {boolean} whether this set accepted a pick (or stayed inert).
       */
      const run = React.useCallback((option) => {
        if (offer === undefined || !activeRef.current) return false
        const index = offer.options.indexOf(option)
        if (index < 0) return false
        setBusy(true)
        const outcome = sendCandidate(option)
        if (outcome !== false) setClicked({ turn: offer.turn, index, mode: outcome })
        reportClient({ phase: 'render', component: 'suggest-replies/clicked', turn: offer.turn, index, outcome })
        setBusy(false)
        return outcome !== false
      }, [offer, sendCandidate])
      const runRef = React.useRef(run)
      runRef.current = run

      // One report per row set, so `/dsh-desktop-plus/info` shows whether an
      // offer reached this page even when nobody clicked.
      const reportedRef = React.useRef(-1)
      React.useEffect(() => {
        if (offer === undefined || reportedRef.current === offer.turn) return
        reportedRef.current = offer.turn
        reportClient({
          phase: 'render',
          component: 'suggest-replies/offer',
          turn: offer.turn,
          count: offer.options.length,
          chosen: offer.chosen,
          live,
          keys: offer.options.map((_, index) => effectiveKeys(index + 1)),
        })
      }, [offer, live])

      // Publish the deck the shortcut commands resolve against. Only the newest
      // set does: an older turn on screen must not answer for the keyboard.
      React.useEffect(() => {
        if (!live || offer === undefined) return undefined
        const options = offer.options
        const current = {
          sessionId,
          turn: offer.turn,
          options,
          locked: locked || busy,
          send: (index) => {
            const candidate = options[index]
            if (candidate === undefined || current.locked) return false
            const runner = runRef.current
            return typeof runner === 'function' ? runner(candidate) : false
          },
        }
        deck = current
        return () => {
          if (deck === current) deck = EMPTY_DECK
        }
      }, [live, sessionId, offer, locked, busy])

      if (offer === undefined) return null

      // Nothing to announce while the set is still open: the rows are their own
      // explanation. A settled set says what it turned out to be.
      const status = mode === 'inserted'
        ? text('suggestInserted')
        : mode === 'sent'
          ? text('suggestChosen', { n: chosen + 1 })
          : offer.settled === true ? text('suggestIdle') : ''
      const rows = offer.options.map((option, index) => h(SuggestionRow, {
        key: 'suggest-' + index,
        index: index + 1,
        option,
        chosen: chosen === index,
        inert: !interactive,
        // A record keeps no keycap: the shortcut only ever sends the live set.
        keys: live && !locked && !busy && chosen < 0 ? effectiveKeys(index + 1) : '',
        title: interactive
      ? (option.description === '' ? text('suggestSend') : option.description)
      : (status === '' ? option.text : status),
        onClick: () => run(option),
      }))

      return h(
        'div',
        {
          'data-dsh-desktop-plus': 'suggest',
          'data-turn': String(offer.turn),
          'data-live': live ? '1' : '0',
          'data-chosen': chosen >= 0 ? '1' : '0',
        },
        h(
          'div',
          { className: 'dsp-suggest-head' },
          h('span', null, text('suggestGroup')),
          status === '' ? null : h('span', { className: 'dsp-suggest-status' }, status),
        ),
        h('div', { className: 'dsp-suggest-list', role: 'group', 'aria-label': text('suggestGroup') }, rows),
      )
    }

    /**
     * Register this chunk's slot and its shortcut commands.
     * @param {object} ctx - the plugin context.
     * @param {object} rt - the shared runtime from the entry.
     */
    function mount(ctx, rt) {
      runtime = rt
      ensureCss()
      reportClient({
        phase: 'render',
        component: 'suggest-replies/mounted',
        hasShortcuts: ctx.get('shortcuts') !== undefined,
        hasSlots: ctx.get('slots') !== undefined,
      })
      rt.mountSlot('conversation.chat.turnTail', () =>
        ctx.slots.register({ name: 'conversation.chat.turnTail', id: 'dsh-desktop-plus-suggest', order: 10 }, SuggestRepliesTail),
      )
      ctx.inject(['shortcuts'], (scope) => {
        shortcuts = scope.get('shortcuts')
        scope.effect(() => {
          const disposers = []
          for (let index = 1; index <= SHORTCUT_SLOTS; index += 1) {
            const defaults = {}
            for (const profile of PROFILES) defaults[profile] = defaultBinding(index, profile)
            try {
              disposers.push(scope.shortcuts.register({
                id: 'suggestReplies.' + index,
                label: () => text('suggestShortcut', { n: index }),
                aliases: ['suggest reply', 'candidate reply', 'quick reply'],
                regions: ['page', 'editable', 'terminal'],
                modals: [],
                resolve: () => {
                  const send = deck.send
                  if (typeof send !== 'function' || deck.locked || deck.options.length < index) {
                    return { status: 'blocked', reason: text('suggestNone') }
                  }
                  return { status: 'handled', run: () => { send(index - 1) } }
                },
              }))
            } catch (error) {
              // A taken combination costs the shortcut, never the rows.
              reportClient({ phase: 'render', component: 'suggest-replies/shortcut-refused', error: String(error?.message ?? error) })
            }
          }
          return () => {
            shortcuts = null
            for (const dispose of disposers) {
              try {
                dispose()
              } catch {
                // Disposal of a refused registration is another plugin's problem.
              }
            }
          }
        }, 'dsh-desktop-plus: suggest replies shortcuts')
      })
    }

    return { mount }
  },
})
