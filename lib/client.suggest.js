/**
 * Web client chunk: the candidate replies an agent offers above the composer.
 *
 * Loaded by `lib/client.js` through `require.async('./client.suggest.js')`.
 *
 * The rows live in `conversation.input.dock` — full width, above the composer
 * card, in the same column as the composer, so the two share one left and right
 * edge. They are deliberately *not* a popup and not a composer takeover: a
 * candidate is ordinary text, and the shipped `ask_user_question` card already
 * owns the composer seat when the agent needs an answer rather than a shortcut.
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

    /** Stable empty list, so the deck effect does not rerun on every render. */
    const NO_OPTIONS = []

    /**
     * The rows currently on screen. Shortcut commands resolve against this deck:
     * a command must answer synchronously, and only for the Session whose rows
     * the user can actually see.
     * @type {{sessionId: string, options: readonly object[], locked: boolean, send: ((index: number) => boolean) | null}}
     */
    let deck = { sessionId: '', options: NO_OPTIONS, locked: true, send: null }

    /** The shortcut service, when this deployment has one. */
    let shortcuts = null

    /** Static CSS, installed once per page. */
    const SUGGEST_CSS = "[data-dsh-desktop-plus=\"suggest\"]{display:flex;justify-content:center;padding:4px var(--dsh-composer-side-clearance,16px) 8px}[data-dsh-desktop-plus=\"suggest\"] > .dsp-suggest-inner{display:flex;flex-direction:column;gap:1px;width:100%;max-width:min(var(--dsh-composer-card-max-width,952px),100%)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row{display:flex;align-items:flex-start;gap:8px;width:100%;min-width:0;min-height:40px;padding:8px 12px 8px 8px;border:.5px solid transparent;border-radius:var(--dsw-radius-md);background:0 0;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer;transition:background-color .12s ease,border-color .12s ease}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l2)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row:disabled{opacity:.5;cursor:default}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row:disabled:hover{background:0 0;border-color:transparent}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--rec{background:var(--dsw-alias-state-business-tertiary);border-color:var(--dsw-alias-state-business-primary)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--rec:hover{background:var(--dsw-alias-state-business-tertiary);border-color:var(--dsw-alias-state-business-primary)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-num{display:grid;place-items:center;flex:0 0 20px;width:20px;height:20px;margin-top:2px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:500;line-height:18px}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--rec .dsp-suggest-num{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-on-color)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-copy{display:flex;flex:1;flex-direction:column;min-width:0}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-label{font-size:14px;line-height:24px;font-weight:500;overflow-wrap:anywhere}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-desc{font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-key{flex:none;margin-top:3px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:18px;font-family:var(--dsh-code-font-family,ui-monospace,SFMono-Regular,Consolas,monospace);white-space:nowrap}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--close{margin-top:2px}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--close .dsp-suggest-num{background:0 0;color:var(--dsw-alias-label-tertiary)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--close .dsp-suggest-label{color:var(--dsw-alias-label-secondary);font-weight:400}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-row--close:hover .dsp-suggest-label{color:var(--dsw-alias-label-primary)}[data-dsh-desktop-plus=\"suggest\"] .dsp-suggest-note{padding:2px 0 0 8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:20px}"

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
     * One row: number, label, optional second line, and the slot's shortcut.
     * @param {object} props - row values and callbacks.
     * @returns {object} the element.
     */
    function SuggestionRow(props) {
      const option = props.option
      const keys = props.keys
      return h(
        'button',
        {
          type: 'button',
          className: 'dsp-suggest-row' + (option.recommended === true ? ' dsp-suggest-row--rec' : ''),
          disabled: props.disabled,
          'aria-label': option.description === '' ? option.text : option.text + '，' + option.description,
          title: props.locked === true ? text('suggestLocked') : (option.description === '' ? option.text : option.description),
          'data-dsh-desktop-plus-suggest-row': String(props.index),
          onClick: props.onClick,
        },
        h('span', { className: 'dsp-suggest-num', 'aria-hidden': 'true' }, String(props.index)),
        h(
          'span',
          { className: 'dsp-suggest-copy' },
          h('span', { className: 'dsp-suggest-label' }, option.text),
          option.description === '' ? null : h('span', { className: 'dsp-suggest-desc' }, option.description),
        ),
        keys === '' ? null : h('span', { className: 'dsp-suggest-key', 'aria-hidden': 'true' }, keys),
      )
    }

    /**
     * The candidate rows for one Session, or nothing at all.
     *
     * It renders nothing while no candidates are current, while a pending
     * question owns the composer seat, and while the composer refuses edits — so
     * an idle conversation costs no height and never duplicates another plugin's
     * options.
     * @param {object} props - standard Session slot props plus `input`.
     * @returns {object | null} the element.
     */
    function SuggestReplies(props) {
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : ''
      const offered = props?.useProjection?.(PROJECTION)
      const options = Array.isArray(offered?.options) && offered.options.length > 0 ? offered.options : NO_OPTIONS
      const insertOnly = offered?.insertOnly === true
      const status = props?.useSessionStatus?.((snapshot) => (sessionId === '' ? undefined : snapshot.get(sessionId)))
      const pending = status?.pendingInteraction
      const running = status?.running === true
      const phase = typeof props?.input?.phase === 'string' ? props.input.phase : 'plain'
      const draft = typeof props?.input?.draft === 'string' ? props.input.draft : ''
      const locked = phase !== 'plain'
      const inputActions = props?.inputActions
      const [busy, setBusy] = React.useState(false)
      const [dismissed, setDismissed] = React.useState('')
      // A dismissed set stays hidden — and un-runnable by shortcut — until the agent offers a different one.
      const hiddenOffer = dismissed !== '' && dismissed === (offered?.callId ?? '')

      /** The rows wrapper, measured for the alignment diagnostics below. */
      const innerRef = React.useRef(null)

      // A new candidate set starts clickable: an in-flight flag belongs to the set
      // that set it, never to the one that replaces it.
      React.useEffect(() => {
        setBusy(false)
      }, [offered?.callId])

      /** Latest values for callbacks reached outside React's render cycle. */
      const latest = React.useRef({ inputActions, draft, insertOnly, options })
      React.useEffect(() => {
        latest.current = { inputActions, draft, insertOnly, options }
      })

      /**
       * Send (or, with a draft already present, insert) one candidate.
       * @param {object} option - the candidate.
       * @returns {boolean} whether the composer accepted it.
       */
      const sendCandidate = React.useCallback((option) => {
        const current = latest.current
        const actions = current.inputActions
        if (typeof actions?.setDraft !== 'function' || typeof actions?.submit !== 'function') return false
        const typed = typeof current.draft === 'string' ? current.draft : ''
        try {
          if (current.insertOnly === true || typed.trim() !== '') {
            // Never clobber words the user is already writing: insert at the caret.
            const span = typeof actions.captureInsertion === 'function' ? actions.captureInsertion() : undefined
            if (span !== undefined && typeof actions.insertText === 'function' && actions.insertText(option.text, span) === true) return true
            actions.setDraft(option.text)
            return current.insertOnly !== true
          }
          actions.setDraft(option.text)
          actions.submit()
          return true
        } catch (error) {
          reportClient({ phase: 'render', component: 'suggest-replies/send-failed', error: String(error?.message ?? error) })
          return false
        }
      }, [])

      // One report per candidate set, so `/dsh-desktop-plus/info` shows whether
      // the offer reached this page even when nobody clicked.
      React.useEffect(() => {
        if (options.length === 0) return
        reportClient({
          phase: 'render',
          component: 'suggest-replies/offer',
          count: options.length,
          callId: offered?.callId ?? '',
          insertOnly: offered?.insertOnly === true,
          keys: options.map((_, index) => effectiveKeys(index + 1)),
          // Alignment facts: the rows must come out the width of the composer card.
          width: innerRef.current === null ? null : Math.round(innerRef.current.getBoundingClientRect().width),
          maxWidth: innerRef.current === null ? null : getComputedStyle(innerRef.current).maxWidth,
        })
      }, [offered?.callId, options])

      // Publish the deck the shortcut commands resolve against.
      React.useEffect(() => {
        deck = {
          sessionId,
          options,
          locked: locked || busy || hiddenOffer || pending !== undefined,
          send: (index) => {
            const option = latest.current.options[index]
            if (option === undefined || deck.locked) return false
            return sendCandidate(option)
          },
        }
        return () => {
          if (deck.sessionId === sessionId) deck = { sessionId: '', options: NO_OPTIONS, locked: true, send: null }
        }
      }, [sessionId, options, locked, busy, hiddenOffer, pending, sendCandidate])

      if (options.length === 0 || pending !== undefined || hiddenOffer) return null

      const run = (option) => {
        if (locked || busy) return
        setBusy(true)
        const accepted = sendCandidate(option)
        reportClient({ phase: 'render', component: 'suggest-replies/clicked', accepted, insertOnly: latest.current.insertOnly })
        // The offer clears when the Host folds the next user message. An accepted
        // click hides this set through `dismissed`, so nothing can be clicked
        // twice and the flag must not outlive the click: it used to stay set,
        // which greyed out every row of the *next* offer (a different set).
        if (accepted) setDismissed(offered?.callId ?? '')
        setBusy(false)
      }

      const rows = []
      for (let index = 0; index < options.length; index += 1) {
        rows.push(h(SuggestionRow, {
          key: 'suggest-' + index,
          index: index + 1,
          option: options[index],
          keys: effectiveKeys(index + 1),
          disabled: locked || busy,
          locked,
          onClick: () => run(options[index]),
        }))
      }
      rows.push(h(
        'button',
        {
          key: 'suggest-close',
          type: 'button',
          className: 'dsp-suggest-row dsp-suggest-row--close',
          'aria-label': text('suggestClose'),
          title: text('suggestClose'),
          onClick: () => setDismissed(offered?.callId ?? ''),
        },
        h('span', { className: 'dsp-suggest-num', 'aria-hidden': 'true' }, '✕'),
        h('span', { className: 'dsp-suggest-copy' }, h('span', { className: 'dsp-suggest-label' }, text('suggestClose'))),
      ))

      const note = locked
        ? h('div', { className: 'dsp-suggest-note', role: 'status' }, text('suggestLocked'))
        : running
          ? h('div', { className: 'dsp-suggest-note', role: 'status' }, text('suggestRunning'))
          : null

      return h(
        'div',
        { 'data-dsh-desktop-plus': 'suggest' },
        h(
          'div',
          { className: 'dsp-suggest-inner', ref: innerRef },
          h('div', { className: 'dsp-suggest-list', role: 'group', 'aria-label': text('suggestGroup') }, rows),
          note,
        ),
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
      rt.mountSlot('conversation.input.dock', () =>
        ctx.slots.register({ name: 'conversation.input.dock', id: 'dsh-desktop-plus-suggest', order: 20 }, SuggestReplies),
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
                defaults,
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
