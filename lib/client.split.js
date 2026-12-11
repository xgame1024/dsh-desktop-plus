/**
 * Web client chunk: split workspace.
 * The surface the app opens on: the Session the product already shows becomes
 * one full-size pane, and a session row dragged onto a pane's edge splits that
 * one full-size pane, and a session row dragged onto a pane's edge splits that
 * pane, onto its middle or tab strip adds a tab. The gesture carries the whole
 * UI: no text and no buttons to learn.
 *
 * Loaded by `lib/client.js` through `require.async('./client.split.js')`.
 *
 * - The `main` entry keyed `conversation`, shadowed at a lower priority:
 *   the shell keeps `activePanelId` null, and that null leaves the right
 *   sidebar (`RightbarRoot`) and the Session title in the window title
 *   (`DocumentTitle`) working. `layout.selectPanel` stays uncalled.
 *   With no Session selected the workspace renders the product's blank home from
 *   `conversation.content`, which lives outside the pane tree.
 * - One tab body = `<SessionProvider session={reference}>` around
 *   `conversation.content` in its `embedded` occurrence, so composer, queue,
 *   interruption and history stay the shipped ones. The product's own
 *   `conversation.header` stays out of them: a slot name belongs to one entry,
 *   and that entry is `main.conversation`.
 * - Panes form a split tree; ratios are dragged; the tree persists in
 *   localStorage under `dsh-desktop-plus.split.v1`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.split.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /**
     * The product's own UI primitives, when this shell exposes them.
     *
     * They are a platform singleton in the module table, so the same `Button` the
     * shipped header draws its "More" action with is reachable from here — which
     * is how an icon button matches its neighbour exactly rather than approximating
     * its metrics. A shell that omits them leaves this null and the opener draws
     * its own markup.
     */
    let primitives = null
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch { primitives = null }

    let runtime = null
    const report = payload => runtime.reportClient(payload)
    const context = () => runtime.getContext()
    const text = (key, values) => runtime.text(key, values)

    /**
     * The `main` entry key this workspace takes over.
     *
     * The shell renders the centre column with `entryKey: activePanelId ??
     * 'conversation'`, and two shell decisions hang off that null: `RightbarRoot`
     * hides the right sidebar while a panel is selected, and `DocumentTitle`
     * drops the Session title from the window title for the same reason. A panel
     * of our own would be a different key and lose both, so this workspace
     * occupies the Conversation's key instead — from the shell's point of view it
     * *is* the conversation surface.
     */
    const MAIN_KEY = 'conversation'
    /** A keyed slot lets the lowest priority win the key, which is how this shadows. */
    const MAIN_PRIORITY = -1
    /** Session-scoped child slot: one tab's Conversation. */
    const BODY_SLOT = 'plus.split.body'
    /**
     * Session-scoped child slot: a pane header's own utility seat.
     *
     * The shipped header keeps these contributions in
     * `conversation.session.header.utilities`, which belongs to
     * `main.conversation` and renders from there alone. A seat of our own lets such
     * a contributor register a second time: the conversation preview, whose column
     * and open/close control both hang off that entry, keeps showing in a split.
     */
    const PANE_UTILITY_SLOT = 'plus.split.pane.utility'
    /**
     * Persisted layout. Bumped to v2 with the shadow change: a pane's tabs used
     * to be whatever the user had piled up in a separate panel, and now the
     * focused tab follows the product's navigation, so a stored v1 layout would
     * resurrect tabs nobody asked for. The old key is left alone (harmless) and
     * simply unused.
     */
    const STORE_KEY = 'dsh-desktop-plus.split.v2'
    const MAX_GROUPS = 4
    const EDGE = 0.25
    const SOURCE = 'splitWorkspace'
    const ATTR_GROUP = 'data-dsh-plus-group'
    const ATTR_STRIP = 'data-dsh-plus-strip'
    const ATTR_TAB = 'data-dsh-plus-session'
    const ROW_PREFIX = 'session:'
    /** The one View the product hides while developer tools are off. */
    const TRAJECTORY_VIEW_ID = 'trajectory'
    /** The View the product falls back to when no stored preference resolves. */
    const CHAT_VIEW_ID = 'chat'
    /**
     * The Views that ride the pane's own side column instead of replacing the
     * Conversation body.
     *
     * The product registers both into the same `conversation.view` roster the
     * shipped header switches between, and neither takes the transcript's place: a
     * trace or a cost table is read *against* the messages that produced it.
     * Everything else keeps the shipped switch behaviour, so a View another plugin
     * registers works as before.
     */
    const SIDE_VIEW_IDS = ['trajectory', 'stats']
    /**
     * Persisted side column state: the Views it holds as tabs, which one is in
     * front, and how wide the column is. One key for both shapes — an older
     * record with a single `view` is read as a one-tab column.
     */
    const SIDE_STORE_KEY = 'dsh-desktop-plus.side.v1'
    const SIDE_DEFAULT_WIDTH = 380
    const SIDE_MIN_WIDTH = 220

    /**
     * Address prefix of the right sidebar's chat resource for one subagent
     * Conversation.
     *
     * The product's own helper for this address lives inside
     * @deepseek-ai/dsh-client-ui-subagent, whose chunk exports its plugin body and
     * nothing else, so the address is rebuilt from its published shape:
     * dsh-resource://subagentchat/session/<child>?parent=<parent>&mode=<mode>, with
     * the query carrying exactly the routing facts the sidebar parser needs back.
     */
    const SUBAGENT_CHAT_ADDRESS = 'dsh-resource://subagentchat/session/'

    let ctx = null
    let provider = null
    /** Whether the missing-framework-props diagnosis has already been reported. */
    let subagentProbe = false
    /** `ctx.get('layout')`: the cordis proxy answers `ctx.layout` only after a declared inject. */
    let layoutService = null
    let tree = null
    /**
     * Persisted layout, kept raw until the Session roster can validate its
     * tabs: on a cold load the list is still 'pending' when this chunk mounts,
     * and validating then would drop every tab and lose the saved split.
     */
    let stored = null
    let activeGroupId = null
    let seq = 0
    let dragSession = null
    let dropTarget = null
    let nullReported = false
    /** True while the workspace is the rendered main occupant. */
    let workspaceMounted = false
    /** The workspace's own root element: what an empty workspace offers as a drop target. */
    let workspaceNode = null
    /** Pane id → selected View id; Chat is the product's own default. */
    const viewOf = new Map()
    /** The View the pane's embedded occurrence draws, read by its Views seat. */
    const ViewChoice = React.createContext(CHAT_VIEW_ID)
    const refs = new Map()
    const listeners = new Set()

    function notify() {
      for (const listener of listeners) { try { listener() } catch { /* keep the others */ } }
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }

    function nextId(prefix) { seq += 1; return prefix + seq }

    /* ---------- sessions ---------- */

    function sessions() { try { return ctx.get('sessions') } catch { return undefined } }
    function rowOf(sessionId) { return sessions()?.list?.getSnapshot?.()?.byId?.[sessionId] }
    function known(sessionId) { return rowOf(sessionId) !== undefined }
    function titleOf(sessionId) {
      const row = rowOf(sessionId)
      const title = row?.displayTitle ?? row?.title
      return typeof title === 'string' && title !== '' ? title : sessionId
    }

    /* ---------- tree ---------- */

    function mkTab(sessionId) { return { id: nextId('t'), sessionId, title: titleOf(sessionId) } }

    function mkGroup(sessionId) {
      const group = { type: 'group', id: nextId('g'), tabs: [], active: null }
      if (typeof sessionId === 'string' && sessionId !== '') {
        const tab = mkTab(sessionId)
        group.tabs.push(tab)
        group.active = tab.id
      }
      return group
    }

    function eachGroup(node, fn) {
      if (node === null || node === undefined) return
      if (node.type === 'group' && node.tabs !== undefined) { fn(node); return }
      eachGroup(node.a, fn)
      eachGroup(node.b, fn)
    }

    function withGroups(node) { const out = []; eachGroup(node, group => out.push(group)); return out }
    function findGroup(node, gid) { return withGroups(node).find(group => group.id === gid) ?? null }
    function countGroups(node) { return withGroups(node).length }
    function firstGroup(node) { return withGroups(node)[0] ?? null }

    /** Every pane that currently holds this Session, in tree order. */
    function groupsHolding(node, sessionId) {
      return withGroups(node).filter(group => group.tabs.some(tab => tab.sessionId === sessionId))
    }

    function removeGroupNode(node, gid) {
      if (node === null || node === undefined) return null
      if (node.type === 'group') return node.id === gid ? null : node
      const a = removeGroupNode(node.a, gid)
      const b = removeGroupNode(node.b, gid)
      if (a === null) return b
      if (b === null) return a
      node.a = a
      node.b = b
      return node
    }

    function splitGroupNode(node, gid, dir, side, fresh) {
      if (node === null || node === undefined) return null
      if (node.type === 'group') {
        if (node.id !== gid) return node
        return {
          type: 'split', id: nextId('s'), dir, ratio: 0.5,
          a: side === 'start' ? fresh : node,
          b: side === 'start' ? node : fresh,
        }
      }
      node.a = splitGroupNode(node.a, gid, dir, side, fresh)
      node.b = splitGroupNode(node.b, gid, dir, side, fresh)
      return node
    }

    function groupOfTab(tabId) { return withGroups(tree).find(group => group.tabs.some(tab => tab.id === tabId)) ?? null }

    function activeTabOf(group) {
      if (group === null) return null
      return group.tabs.find(tab => tab.id === group.active) ?? group.tabs[0] ?? null
    }

    /**
     * Keep a Session in one pane only: take it out of every pane except `keep`,
     * and drop the panes that leaves empty.
     *
     * A Session is one live conversation with one binding, so a second pane would
     * hold a copy rather than another view of it; every gesture that puts a
     * Session on screen therefore *moves* it here. Restored layouts run through the
     * same rule, so a layout saved before this invariant existed heals on the next
     * load.
     * @param {string} sessionId - the Session to de-duplicate.
     * @param {string|null} keep - the one pane allowed to keep it, or null to keep none.
     */
    function evictSession(sessionId, keep) {
      for (const group of groupsHolding(tree, sessionId)) {
        if (group.id === keep) {
          const first = group.tabs.find(tab => tab.sessionId === sessionId)
          const extra = group.tabs.filter(tab => tab !== first && tab.sessionId === sessionId)
          if (extra.length === 0) continue
          const activeWasExtra = extra.some(tab => tab.id === group.active)
          group.tabs = group.tabs.filter(tab => tab === first || tab.sessionId !== sessionId)
          if (activeWasExtra) group.active = first.id
          continue
        }
        group.tabs = group.tabs.filter(tab => tab.sessionId !== sessionId)
        if (group.tabs.length === 0) tree = removeGroupNode(tree, group.id)
        else if (!group.tabs.some(tab => tab.id === group.active)) group.active = group.tabs[0].id
      }
      if (tree !== null && findGroup(tree, activeGroupId) === null) {
        const group = firstGroup(tree)
        activeGroupId = group === null ? null : group.id
      }
    }

    /* ---------- persistence ---------- */

    function save() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ tree, activeGroupId, seq })) } catch { /* memory only */ }
    }

    /**
     * Rebuild a stored layout into a valid one.
     *
     * `seen` carries the Sessions claimed so far, so the first pane in tree order
     * keeps each of them and later copies are dropped: a layout saved before the
     * one-pane-per-Session rule (or edited by hand) comes back valid, with each
     * conversation in one pane.
     */
    function sanitize(node, seen) {
      if (node === null || node === undefined || typeof node !== 'object') return null
      if (node.type === 'group') {
        const tabs = Array.isArray(node.tabs)
          ? node.tabs.filter(tab => {
            if (tab === null || typeof tab !== 'object' || !known(tab.sessionId)) return false
            if (seen.has(tab.sessionId)) return false
            seen.add(tab.sessionId)
            return true
          })
          : []
        if (tabs.length === 0) return null
        const active = tabs.some(tab => tab.id === node.active) ? node.active : tabs[0].id
        return { type: 'group', id: String(node.id ?? nextId('g')), tabs, active }
      }
      const a = sanitize(node.a, seen)
      const b = sanitize(node.b, seen)
      if (a === null) return b
      if (b === null) return a
      const ratio = Number.isFinite(node.ratio) ? Math.min(0.85, Math.max(0.15, node.ratio)) : 0.5
      return { type: 'split', id: String(node.id ?? nextId('s')), dir: node.dir === 'col' ? 'col' : 'row', ratio, a, b }
    }

    /**
     * Read the stored layout without deciding anything about it.
     *
     * `sanitize` drops tabs whose Session the roster leaves unlisted, so the tree
     * rebuilds once that roster has landed; `restore` runs it.
     */
    function load() {
      try {
        const raw = localStorage.getItem(STORE_KEY)
        if (raw === null || raw === '') return
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return
        stored = parsed.tree ?? null
        seq = Number.isFinite(parsed.seq) ? parsed.seq : seq
        activeGroupId = typeof parsed.activeGroupId === 'string' ? parsed.activeGroupId : null
      } catch { stored = null }
    }

    /**
     * Turn the stored layout into the live tree, now that the roster distinguishes
     * a deleted Session from one still loading.
     * @returns whether any pane survived.
     */
    function restore() {
      if (stored === null) return false
      tree = sanitize(stored, new Set())
      stored = null
      if (tree !== null && findGroup(tree, activeGroupId) === null) {
        const group = firstGroup(tree)
        activeGroupId = group === null ? null : group.id
      }
      return tree !== null
    }

    /* ---------- references ---------- */

    function acquire(sessionId) {
      const held = refs.get(sessionId)
      if (held !== undefined) return held
      const service = sessions()
      if (service === undefined || typeof service.retain !== 'function') return undefined
      try {
        const reference = service.retain(sessionId, { source: SOURCE })
        refs.set(sessionId, reference)
        return reference
      } catch (error) {
        report({ phase: 'split-retain-failed', sessionId, error: String(error?.message ?? error) })
        return undefined
      }
    }

    function releaseUnused() {
      const used = new Set()
      for (const group of withGroups(tree)) for (const tab of group.tabs) used.add(tab.sessionId)
      for (const [sessionId, reference] of [...refs]) {
        if (used.has(sessionId)) continue
        try { reference.release() } catch { /* idempotent */ }
        refs.delete(sessionId)
      }
    }

    function releaseAll() {
      for (const [, reference] of [...refs]) { try { reference.release() } catch { /* idempotent */ } }
      refs.clear()
    }

    /* ---------- mutations ---------- */

    /** The Session the focused pane shows, which is also the product's current one. */
    function focusedSession() {
      const group = findGroup(tree, activeGroupId) ?? firstGroup(tree)
      return activeTabOf(group)?.sessionId
    }

    /**
     * Ask the product to navigate to a Session.
     *
     * This workspace *is* the conversation surface, so the shell keeps deciding
     * what "current" means: the window title, the right sidebar and the composer
     * drafts all follow `ctx.uiWorkspace.openSession`, and the panes follow it in
     * turn through `syncFromCurrent`. Both directions run under `syncing` so a
     * navigation each side triggers for the other settles once.
     */
    function navigate(sessionId) {
      if (syncing || typeof sessionId !== 'string' || sessionId === '') return
      try {
        const navigation = ctx.get('uiWorkspace')
        if (navigation !== undefined && typeof navigation.openSession === 'function') navigation.openSession(sessionId)
      } catch (error) {
        report({ phase: 'split-navigate-failed', error: String(error?.message ?? error) })
      }
    }

    function afterChange() {
      releaseUnused()
      save()
      if (tree !== null && findGroup(tree, activeGroupId) === null) {
        const group = firstGroup(tree)
        activeGroupId = group === null ? null : group.id
      }
      notify()
      navigate(focusedSession())
    }

    function dropTab(tabId) {
      const group = groupOfTab(tabId)
      if (group === null) return
      // The workspace is the conversation surface now, so something always stays on
      // screen: the interface drops the close control from the last pane's last tab.
      if (countGroups(tree) === 1 && group.tabs.length === 1) return
      group.tabs = group.tabs.filter(tab => tab.id !== tabId)
      if (group.active === tabId) group.active = group.tabs.length > 0 ? group.tabs[0].id : null
      if (group.tabs.length === 0) {
        tree = removeGroupNode(tree, group.id)
        if (activeGroupId === group.id) {
          const group2 = firstGroup(tree)
          activeGroupId = group2 === null ? null : group2.id
        }
      }
    }

    function joinGroup(gid, sessionId) {
      if (findGroup(tree, gid) === null) return false
      // One pane per Session: the Session leaves the pane that held it and lands
      // here, which is the same thing dropping one of its tabs here would do.
      evictSession(sessionId, gid)
      const group = findGroup(tree, gid)
      if (group === null) return false
      const existing = group.tabs.find(tab => tab.sessionId === sessionId)
      if (existing !== undefined) {
        group.active = existing.id
      } else {
        const tab = mkTab(sessionId)
        group.tabs.push(tab)
        group.active = tab.id
        acquire(sessionId)
      }
      activeGroupId = group.id
      afterChange()
      return true
    }

    function splitWith(gid, dir, side, sessionId) {
      const target = findGroup(tree, gid)
      if (target === null) return false
      // The pane being split holds this Session and nothing else: the split
      // would be that same pane twice, so the drop stays where the Session
      // already is.
      if (target.tabs.length === 1 && target.tabs[0].sessionId === sessionId) {
        activeGroupId = target.id
        afterChange()
        return false
      }
      // A Session lives in one pane only, so an edge drop moves it into the new
      // pane rather than leaving a copy behind in the pane that had it.
      evictSession(sessionId, null)
      if (findGroup(tree, gid) === null) { afterChange(); return false }
      const fresh = mkGroup(sessionId)
      tree = splitGroupNode(tree, gid, dir, side, fresh) ?? fresh
      activeGroupId = fresh.id
      acquire(sessionId)
      afterChange()
      return true
    }

    function moveTab(tabId, gid) {
      const from = groupOfTab(tabId)
      if (from === null) return false
      const tab = from.tabs.find(candidate => candidate.id === tabId)
      if (tab === undefined) return false
      if (from.id === gid) { return joinGroup(gid, tab.sessionId) }
      dropTab(tabId)
      const to = findGroup(tree, gid)
      if (to === null) { afterChange(); return false }
      const existing = to.tabs.find(candidate => candidate.sessionId === tab.sessionId)
      if (existing !== undefined) {
        to.active = existing.id
      } else {
        to.tabs.push(tab)
        to.active = tab.id
      }
      activeGroupId = to.id
      afterChange()
      return true
    }

    /** Reset the workspace to one full-size pane on that Session. */
    function enterWorkspace(sessionId) {
      tree = mkGroup(sessionId)
      const group = firstGroup(tree)
      activeGroupId = group === null ? null : group.id
      acquire(sessionId)
      save()
      notify()
      navigate(sessionId)
    }

    /* ---------- boot ---------- */

    /**
     * The Session the product currently shows.
     *
     * Read from the ui-session scope adapter: its `current` source is the main
     * binding, held by Workspace navigation rather than by whichever main panel
     * renders, so it keeps answering while the shipped Conversation is unmounted.
     * @returns the current Session id, or undefined before one is selected.
     */
    function currentSessionId() {
      try {
        const binding = ctx.get('uiSession')?.adapter?.current?.getSnapshot?.()
        const key = binding?.key
        if (typeof key === 'string' && key !== '') return key
      } catch { /* fall through to the roster */ }
      // The product answers the same question this way in ui-layout's
      // DocumentTitle: the row that carries a `mainView` retain is the current
      // Session, and Workspace navigation holds that retain even when some other
      // plugin's global panel sits on screen.
      try {
        const rows = sessions()?.list?.getSnapshot?.()?.byId ?? {}
        for (const id of Object.keys(rows)) {
          if ((rows[id]?.retainedBy?.mainView ?? 0) > 0) return id
        }
      } catch { /* nothing to read */ }
      return undefined
    }

    /**
     * Whether the Session roster has landed, which makes a stored layout safe
     * to validate: before it lands every tab looks deleted.
     * @returns true once the list reports its first successful pull.
     */
    function rosterReady() {
      try {
        const snapshot = sessions()?.list?.getSnapshot?.()
        return snapshot !== null && snapshot !== undefined && snapshot.phase !== 'pending'
      } catch { return false }
    }

    /** Guard for the two-way sync between the panes and the product's current Session. */
    let syncing = false

    /**
     * Follow the product's current Session in the focused pane.
     *
     * The shell still owns which Session is current — the window title, the right
     * sidebar and the composer drafts all read it — so the focused pane mirrors
     * that answer and keeps none of its own: picking a row in the sidebar replaces
     * the focused pane's tab, and picking a tab here asks the product to navigate
     * (see `navigate`). A Session already open in another pane gets focus there,
     * because it lives in one pane only.
     */
    function syncFromCurrent() {
      if (syncing) return
      const sessionId = currentSessionId()
      if (sessionId === undefined || !known(sessionId)) return
      const focused = findGroup(tree, activeGroupId) ?? firstGroup(tree)
      if (tree === null || focused === null) { enterWorkspace(sessionId); return }
      const active = activeTabOf(focused)
      if (active !== null && active.sessionId === sessionId) return
      const owner = withGroups(tree).find(group => group.tabs.some(tab => tab.sessionId === sessionId)) ?? null
      syncing = true
      try {
        if (owner !== null) {
          const tab = owner.tabs.find(candidate => candidate.sessionId === sessionId)
          if (tab !== undefined) owner.active = tab.id
          activeGroupId = owner.id
          evictSession(sessionId, owner.id)
          save()
          notify()
          return
        }
        const tab = mkTab(sessionId)
        if (active === null) focused.tabs.push(tab)
        else focused.tabs = focused.tabs.map(candidate => (candidate.id === active.id ? tab : candidate))
        focused.active = tab.id
        activeGroupId = focused.id
        acquire(sessionId)
        releaseUnused()
        save()
        notify()
      } finally { syncing = false }
    }

    /**
     * Build the layout the workspace must always have: the stored one, or one
     * full-size pane on the Session the product shows.
     *
     * Nothing is seeded before a Session exists — that screen belongs to the
     * product's blank home, which the content factory renders for us.
     * @returns whether the workspace has a tree now.
     */
    function ensureTree() {
      if (tree !== null) return true
      if (stored !== null && rosterReady() && restore()) return true
      const sessionId = currentSessionId()
      if (sessionId === undefined || !known(sessionId)) return false
      tree = mkGroup(sessionId)
      const group = firstGroup(tree)
      activeGroupId = group === null ? null : group.id
      acquire(sessionId)
      save()
      notify()
      report({ phase: 'split-seeded', sessionId })
      return true
    }

    /**
     * Keep the workspace in step with the product.
     *
     * The roster, the restored navigation, and every later navigation the user
     * makes elsewhere all arrive after mount, so both sources are watched and the
     * layout is re-derived on each report. The bounded timer covers a cold plugin
     * context that cannot resolve either source yet; it retires once a layout
     * exists.
     * @returns disposer for the watch.
     */
    function watchProduct() {
      const stops = []
      let timer = null
      let ticks = 0
      let disposed = false
      const stop = () => {
        if (disposed) return
        disposed = true
        if (timer !== null) { window.clearTimeout(timer); timer = null }
        for (const off of stops.splice(0)) { try { off() } catch { /* already gone */ } }
      }
      const refresh = () => {
        if (disposed) return
        ensureTree()
        syncFromCurrent()
      }
      try {
        const list = sessions()?.list
        if (list !== undefined && typeof list.subscribe === 'function') stops.push(list.subscribe(refresh))
      } catch { /* the uiSession source still reports */ }
      try {
        const source = ctx.get('uiSession')?.adapter?.current
        if (source !== undefined && typeof source.subscribe === 'function') stops.push(source.subscribe(refresh))
      } catch { /* nothing to watch */ }
      const tick = () => {
        timer = null
        if (disposed) return
        refresh()
        ticks += 1
        if (ticks < 40 && tree === null) timer = window.setTimeout(tick, 100)
      }
      refresh()
      tick()
      return stop
    }

    /* ---------- hit testing ---------- */

    /**
     * Whether this workspace is the surface on screen.
     *
     * It rides the Conversation's key, so `activePanelId` stays null and leaves that
     * question open; being mounted answers it, together with the shell still showing
     * the centre column's conversation entry in place of some other plugin's global
     * panel.
     */
    function panelActive() {
      if (!workspaceMounted) return false
      try {
        const info = layoutService?.panelInfo?.getSnapshot?.()
        return info === null || info === undefined || info.activePanelId === null
      } catch { return true }
    }

    function rectOf(node) {
      if (node === null || node === undefined || typeof node.getBoundingClientRect !== 'function') return null
      const rect = node.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 ? rect : null
    }

    function inRect(rect, x, y, slack) {
      const pad = slack ?? 0
      return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad
    }

    function zoneOf(rect, x, y) {
      const dx = (x - rect.left) / rect.width
      const dy = (y - rect.top) / rect.height
      if (dx < EDGE) return 'start-x'
      if (dx > 1 - EDGE) return 'end-x'
      if (dy < EDGE) return 'start-y'
      if (dy > 1 - EDGE) return 'end-y'
      return 'center'
    }

    function halfRect(rect, zone) {
      if (zone === 'start-x') return { left: rect.left, top: rect.top, width: rect.width / 2, height: rect.height }
      if (zone === 'end-x') return { left: rect.left + rect.width / 2, top: rect.top, width: rect.width / 2, height: rect.height }
      if (zone === 'start-y') return { left: rect.left, top: rect.top, width: rect.width, height: rect.height / 2 }
      if (zone === 'end-y') return { left: rect.left, top: rect.top + rect.height / 2, width: rect.width, height: rect.height / 2 }
      return rect
    }

    /**
     * Whether an edge drop on this pane joins instead of splitting, because the drag
     * started there and no tab would stay behind.
     *
     * Splitting a pane with a tab of its own is fine — the tab moves into the new
     * pane and the old one keeps the rest — but only while a tab stays behind: with
     * one tab there, the "new" pane would repeat the same pane and leave the
     * original empty, so the drop joins.
     */
    function ownEdgeRefused(group) {
      if (dragSession === null || dragSession.fromGroupId !== group.id) return false
      return group.tabs.length < 2
    }

    function planAt(event) {
      if (typeof document === 'undefined') return null
      const x = event.clientX
      const y = event.clientY
      if (panelActive() && tree !== null) {
        for (const group of withGroups(tree)) {
          const rect = rectOf(document.querySelector('[' + ATTR_GROUP + '="' + group.id + '"]'))
          if (rect === null || !inRect(rect, x, y, 5)) continue
          const stripRect = rectOf(document.querySelector('[' + ATTR_STRIP + '="' + group.id + '"]'))
          const onStrip = stripRect !== null && y <= stripRect.bottom + 2
          let zone = onStrip ? 'center' : zoneOf(rect, x, y)
          if (zone !== 'center') {
            if (countGroups(tree) >= MAX_GROUPS) zone = 'center'
            else if (ownEdgeRefused(group)) zone = 'center'
          }
          if (zone === 'center') return { mode: 'join', groupId: group.id, rect }
          return {
            mode: 'split', groupId: group.id,
            dir: zone === 'start-x' || zone === 'end-x' ? 'row' : 'col',
            side: zone === 'start-x' || zone === 'start-y' ? 'start' : 'end',
            rect: halfRect(rect, zone),
          }
        }
        return null
      }
      // With no Session selected yet the whole workspace is the target that seeds
      // the first pane.
      const workspace = rectOf(workspaceNode)
      if (workspace !== null && inRect(workspace, x, y, 0)) return { mode: 'enter', rect: workspace }
      return null
    }

    function samePlan(a, b) {
      if (a === null || b === null) return a === b
      return a.mode === b.mode && a.groupId === b.groupId && a.dir === b.dir && a.side === b.side
    }

    /* ---------- drag ---------- */

    /** True while the pointer is over a shipped session row: its own reorder drop must keep working. */
    function overSessionRow(event) {
      const target = event.target
      if (target === null || typeof target.closest !== 'function') return false
      return target.closest('[data-row-key^="' + ROW_PREFIX + '"]') !== null
    }

    function onDragStart(event) {
      const target = event.target
      if (target === null || typeof target.closest !== 'function') return
      const tabNode = target.closest('[' + ATTR_TAB + ']')
      if (tabNode !== null) {
        const sessionId = tabNode.getAttribute(ATTR_TAB)
        if (sessionId === null || sessionId === '') return
        dragSession = {
          sessionId,
          fromGroupId: tabNode.getAttribute(ATTR_GROUP) ?? null,
          fromTabId: tabNode.getAttribute('data-dsh-plus-tab-id') ?? null,
        }
        return
      }
      const row = target.closest('[data-row-key^="' + ROW_PREFIX + '"]')
      if (row === null) return
      let sessionId = ''
      try { sessionId = event.dataTransfer === null || event.dataTransfer === undefined ? '' : event.dataTransfer.getData('text/plain') } catch { sessionId = '' }
      if (sessionId === '') sessionId = String(row.getAttribute('data-row-key') ?? '').slice(ROW_PREFIX.length)
      if (sessionId === '') return
      dragSession = { sessionId, fromGroupId: null, fromTabId: null }
      nullReported = false
      report({ phase: 'split-arm', sessionId, known: known(sessionId) })
    }

    function onDragOver(event) {
      if (dragSession === null) return
      const plan = planAt(event)
      if (plan === null) {
        if (dropTarget !== null) { dropTarget = null; notify() }
        // A text drop outside our zones would navigate the whole page away.
        if (!overSessionRow(event)) {
          event.preventDefault()
          if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'none'
        }
        if (!nullReported) {
          nullReported = true
          report({ phase: 'split-plan-null', panelActive: panelActive(), workspace: rectOf(workspaceNode) !== null })
        }
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (event.dataTransfer !== null && event.dataTransfer !== undefined) event.dataTransfer.dropEffect = 'move'
      if (!samePlan(dropTarget, plan)) { dropTarget = plan; notify() }
    }

    function onDrop(event) {
      if (dragSession === null) return
      const plan = planAt(event)
      const overRow = overSessionRow(event)
      const drag = dragSession
      dragSession = null
      dropTarget = null
      notify()
      if (plan === null) {
        if (!overRow) {
          event.preventDefault()
          event.stopPropagation()
          report({ phase: 'split-suppressed-default' })
        }
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (drag.fromTabId !== null) {
        if (plan.mode === 'join') { moveTab(drag.fromTabId, plan.groupId); return }
        const from = groupOfTab(drag.fromTabId)
        if (from !== null && from.id === plan.groupId && from.tabs.length < 2) return
        // An edge drop makes a pane of its own, so the tab *moves* into it: it
        // leaves the pane it came from and the fresh pane carries it. Moving it
        // into the target group first would file the same Session in two panes.
        // `splitWith` already evicts the Session from every pane, so the pane the
        // tab started in is emptied by the split itself — dropping the tab first
        // would delete that pane (and the tab with it) when it was the last one.
        if (splitWith(plan.groupId, plan.dir, plan.side, drag.sessionId) !== true) afterChange()
        report({ phase: 'split-drop', mode: 'split', groupId: plan.groupId ?? null, movedTab: true })
        return
      }
      if (plan.mode === 'enter') enterWorkspace(drag.sessionId)
      else if (plan.mode === 'join') joinGroup(plan.groupId, drag.sessionId)
      else splitWith(plan.groupId, plan.dir, plan.side, drag.sessionId)
      report({ phase: 'split-drop', mode: plan.mode, groupId: plan.groupId ?? null })
    }

    function onDragEnd() {
      if (dragSession === null && dropTarget === null) return
      dragSession = null
      dropTarget = null
      notify()
    }

    /* ---------- components ---------- */

    function useTicker() {
      const [, bump] = React.useState(0)
      React.useEffect(() => subscribe(() => bump(value => value + 1)), [])
    }

    /** Where the drop would land. Its colours are the product's business blue (see PANE_CSS). */
    function PreviewLayer() {
      useTicker()
      if (dropTarget === null) return null
      const rect = dropTarget.rect
      return h('div', {
        'data-dsh-desktop-plus': 'split-preview',
        className: 'dsh-plus-drop-preview',
        style: {
          left: rect.left + 3, top: rect.top + 3,
          width: Math.max(0, rect.width - 6), height: Math.max(0, rect.height - 6),
        },
      })
    }

    function Splitter({ node }) {
      const horizontal = node.dir === 'row'
      return h('div', {
        onPointerDown(event) {
          event.preventDefault()
          const parent = event.currentTarget.parentElement
          const bounds = parent === null ? null : parent.getBoundingClientRect()
          if (bounds === null) return
          const start = horizontal ? event.clientX : event.clientY
          const startRatio = node.ratio
          const total = horizontal ? bounds.width : bounds.height
          if (!(total > 0)) return
          const move = moveEvent => {
            const delta = ((horizontal ? moveEvent.clientX : moveEvent.clientY) - start) / total
            node.ratio = Math.min(0.85, Math.max(0.15, startRatio + delta))
            notify()
          }
          const up = () => {
            save()
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        },
        className: 'dsh-plus-splitter',
        'data-dir': horizontal ? 'row' : 'col',
      })
    }

    /* ---------- pane chrome (a replica of the shipped Conversation header) ---------- */

    /**
     * Chrome the inline-style surface cannot express: the tab and View bars, the
     * hairline between panes, the drop preview. Metrics and tokens are copied from
     * the shipped Conversation header and the frame's column handle, so this
     * workspace follows the product's theme exactly.
     */
    const PANE_CSS = `
/* Windows rounds the centre column's top-left corner and clips any panel
   occupant to it, which rounded this workspace's left edge. CSS cannot reach an
   ancestor from a descendant, and this workspace occupies the Conversation key
   (so the shell's own data-global-panel marker stays absent), so the anchor is
   this workspace's own root: the grid item two levels up is the centre column. */
html[data-windows-titlebar] :has(> * > [data-dsh-desktop-plus="split-workspace"]) {
  border-top-left-radius: 0 !important; }

/* Tokens and metrics below come from the shipped Conversation header
   (ui-conversation ConversationRoot.module.css): a tertiary label whose active
   state rides --dsw-alias-state-business-primary, and a 2px bar reaching 1px
   past the row. Two deliberate departures, both asked for at the desk: the label
   is two steps larger than the product's own tab row (18px/22px at weight 500,
   because a split puts several Conversations side by side and the titles are the
   only thing telling them apart), and neighbouring tabs are visually separated
   (a hairline in the seam, plus ink and a bar on the active tab) rather than
   being loose labels on one flat line. Every colour is a token and every radius
   comes from the chip's own: a theme switch moves this chrome with the product,
   and a token the sheet leaves undefined fails exactly as it fails for the
   product, rather than looking almost right. */

/* The row closes itself off with a hairline under it, so the header reads as a
   band and the content starts clean beneath it. Drawn as the row's first
   generated box: the active tab's bar is a chip pseudo-element and therefore
   paints later, so the bar covers the hairline where it runs. */
.dsh-plus-pane-tabs { position: relative; display: flex; align-items: stretch; flex: none;
  height: 42px; min-width: 0; }
.dsh-plus-pane-tabs::before { content: ''; position: absolute; left: 0; right: 0; bottom: 0;
  height: 1px; background: var(--dsw-alias-border-l3); pointer-events: none; }
/* Only the tabs scroll: the group's actions stay pinned at the right edge. */
.dsh-plus-pane-tab-scroll { display: flex; align-items: stretch; flex: 1 1 auto; min-width: 0;
  gap: 2px; padding-left: 8px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
/* A tab is a chip inset from the row's edges, so hover and active have a surface
   to paint without touching the row itself. Its bottom corners are square: the chip
   lands on the row's hairline and the active bar reaches both of its edges. */
.dsh-plus-pane-tab { position: relative; display: flex; align-items: center; gap: 6px;
  box-sizing: border-box; flex: 0 0 auto; min-width: 136px; max-width: 268px; margin: 5px 0 0;
  padding: 0 4px 0 10px; border: none; border-radius: 6px 6px 0 0; background: transparent;
  font-family: inherit; font-size: 18px; line-height: 22px; font-weight: 500;
  color: var(--dsw-alias-label-tertiary); white-space: nowrap; cursor: grab; }
/* The active bar runs the chip's full width and sits on the chip's own bottom edge
   — which is the row's bottom edge. Square ends because the chip's bottom corners
   are square too, and tall enough to swallow the row's hairline underneath it. */
.dsh-plus-pane-tab::after { content: ''; position: absolute; right: 0; bottom: 0; left: 0;
  height: 3px; background: transparent; }
/* The seam between two idle chips: a hairline centred in the 2px gap that also
   exists between neighbours, so a lone tab shows a clean edge on both sides. */
.dsh-plus-pane-tab + .dsh-plus-pane-tab::before { content: ''; position: absolute; left: -1.5px;
  top: 7px; bottom: 7px; width: 0.5px; background: var(--dsw-alias-border-l3); }
/* Hover and the active tab carry their state through the label colour and the
   active bar alone, so the strip stays flat on the header band and the title sits
   on that band rather than on a shaded block. Every chip stays flat, so the seams
   stay put. */
.dsh-plus-pane-tab:hover { color: var(--dsw-alias-label-secondary); }
.dsh-plus-pane-tab[data-active] { color: var(--dsw-alias-state-business-primary); }
.dsh-plus-pane-tab[data-active]::after { background: var(--dsw-alias-state-business-primary); }
.dsh-plus-pane-tab-label { display: block; max-width: 216px; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
.dsh-plus-pane-tab-close { display: flex; align-items: center; justify-content: center; flex: none;
  width: 20px; height: 20px; padding: 0; border: none; border-radius: 4px; background: transparent;
  font-family: inherit; font-size: 17px; line-height: 1; color: var(--dsw-alias-label-tertiary);
  cursor: pointer; visibility: hidden; }
.dsh-plus-pane-tab:hover .dsh-plus-pane-tab-close,
.dsh-plus-pane-tab[data-active] .dsh-plus-pane-tab-close { visibility: visible; }
.dsh-plus-pane-tab-close:hover { color: var(--dsw-alias-label-primary); }

/* Group actions past the tabs, where an editor group keeps its own. */
.dsh-plus-pane-actions { display: flex; align-items: center; flex: none; gap: 4px;
  margin-left: auto; padding: 0 6px; }
.dsh-plus-pane-view { position: relative; flex: none; box-sizing: border-box; height: 42px;
  padding: 0 10px; border: none; background: transparent; font-family: inherit;
  font-size: 14px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-tertiary);
  cursor: pointer; }
.dsh-plus-pane-view::after { content: ''; position: absolute; right: 10px; bottom: 0; left: 10px;
  height: 2px; border-radius: 2px; background: transparent; }
.dsh-plus-pane-view:hover { color: var(--dsw-alias-label-secondary); }
.dsh-plus-pane-view[aria-selected="true"] { color: var(--dsw-alias-state-business-primary); }
.dsh-plus-pane-view[aria-selected="true"]::after { background: var(--dsw-alias-state-business-primary); }

/* The frame's own column handle is invisible: an 8px hit strip over a hairline
   (AppFrame.module.css .handle), so a split paints exactly the bar the product
   paints. */
.dsh-plus-splitter { position: relative; flex: none; touch-action: none; }
.dsh-plus-splitter[data-dir="row"] { width: 8px; cursor: col-resize; }
.dsh-plus-splitter[data-dir="col"] { height: 8px; cursor: row-resize; }
.dsh-plus-splitter::before { content: ''; position: absolute; background: var(--dsw-alias-border-l3); }
.dsh-plus-splitter[data-dir="row"]::before { top: 0; bottom: 0; left: 3.75px; width: 0.5px; }
.dsh-plus-splitter[data-dir="col"]::before { left: 0; right: 0; top: 3.75px; height: 0.5px; }

/* Drop preview: the business blue the product already uses for an active choice. */
.dsh-plus-drop-preview { position: fixed; pointer-events: none; z-index: 30;
  border: 1px solid var(--dsw-alias-state-business-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 12%, transparent);
  transition: left 110ms ease, top 110ms ease, width 110ms ease, height 110ms ease; }

/* The sidebar opener IS the product's compact Button — the same one the adjacent
   "More" action is — so it brings its own metrics and only needs to stay out of
   the flex flow. The glyph is the left sidebar's panel icon mirrored: the same
   affordance, on the other edge, exactly as the shipped corner button draws it. */
.dsh-plus-sidebar-opener { flex: none; }
.dsh-plus-sidebar-opener-icon { transform: scaleX(-1); }
/* Fallback for a shell that leaves the primitives out: the compact Button's own
   metrics, hand-written, so the row still looks like one row — height 28px,
   padding 0 10px (so an icon-only one is 36px wide, exactly what the primitive
   measures), --dsw-radius-sm and primary ink, which is what ._sm_1ulci_28 puts on
   every compact Button the product draws. */
.dsh-plus-sidebar-opener-fallback { box-sizing: border-box; display: inline-flex; flex: none;
  align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: none;
  border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-primary); cursor: pointer; }
.dsh-plus-sidebar-opener-fallback:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-plus-sidebar-opener-fallback:active { background: var(--dsw-alias-interactive-bg-active); }
/* The blank home has no title bar, so the opener floats in that one state and no
   pane pays a row for a button. */
.dsh-plus-sidebar-float { position: absolute; top: 6px; right: 6px; z-index: 5; }

/* The side column: a second View of the same Session, drawn beside the
transcript instead of replacing it. It is a portal into the Conversation's
content box (see SideSeat), pinned to that box's right edge — the preview
column lives in the same box and steps aside by the width published here
('.dpt-preview' reads --dsh-plus-side-width), so the two columns read left to
right as preview, then this one. Its chrome is the preview column's
vocabulary — a hairline edge, a compact header, an 8px hit strip for the
width — so the two columns an edge of the workspace can grow read as the
same kind of thing. Every colour is a token: an undefined one fails here the way
it fails in the product.

The height is the box itself, top to bottom — bottom: 0, the same two edges the
preview column puts a ladder between, so both columns of the workspace end on the
line the conversation does. Deliberately not a calculation: the two measurements
that describe the visible band (--dsh-conversation-viewport-height and
--dsh-composer-height) are published on the scroll body, which is a CHILD of this
portal's box, so they never reach the column — the calc() that used to stand here
was silently reading its 100dvh / 152px fallbacks and every window got a height of
its own. The sticky composer seat rides above the column's floor (z-index 9 over
6), so filling the box costs the composer nothing, and the Views keep clear of it
on their own (--dsh-trajectory-bottom-clearance, the stats table's own
padding-bottom). Content that outgrows the column scrolls inside it. */
.dsh-plus-side { position: absolute; top: 0; right: 0; bottom: 0; z-index: 6; display: flex;
  flex-direction: column; box-sizing: border-box; min-width: 0; min-height: 0;
  border-left: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base); }
/* The band this column occupies is reserved on the scroll body, added to whatever
   the preview column already reserved there. The rule owns the sum, because two
   independent paddings would fight over the same band. */
[data-dsh-plus-side-open] [data-conversation-scroll]:not(.dsh-plus-side [data-conversation-scroll]) {
  padding-right: calc(var(--dpt-pad-right, 0px) + var(--dsh-plus-side-width, 0px)) !important; }
/* The column's own scrollport: a View renders the way it does in the product —
   it grows and something scrolls it — and here that something is the column.
   It has to be a flex column for the View to grow at all: the View arrives inside
   the product's own .viewArea, whose flex: 1 (or flex: 1 0 auto, in the embedded
   phase) only means something under a flex parent. In a plain block the View
   stops at its content while the column goes on without it — a short stats table
   left its footer sitting mid-panel with half a column of nothing under it. The
   slot anchor between the two is display: contents, so the chain is body >
   .viewArea > View root, and that View's own height: 100% then resolves against a
   stretched, definite .viewArea. No scrollbar-gutter here any more: the View is the
   scroller now, so a reserved gutter would only be 8px the View never gets back. */
.dsh-plus-side-body { display: flex; flex-direction: column; flex: 1; min-height: 0;
  overflow-x: hidden; overflow-y: auto; }
/* The View seat is the product's own .viewArea, and inside the product it is a
   flex item of a scrollport that does the scrolling: flex: 1 0 auto with
   min-height: auto, i.e. content-sized and never shrunk. Here the View is the
   scroller and the column is fixed, so the seat has to take the column's height
   outright — otherwise a long stats table pushes the column taller instead of
   scrolling inside the view, sticky header included. Two !importants, because the
   product states both in a three-part selector. */
.dsh-plus-side-body [data-slot='conversation.session'] > * {
  flex: 1 1 0 !important; min-height: 0 !important; }
.dsh-plus-side-resize { position: absolute; top: 0; bottom: 0; left: -4px; z-index: 3;
  width: 8px; touch-action: none; cursor: col-resize; }
.dsh-plus-side-resize::after { content: ''; position: absolute; top: 0; bottom: 0; left: 3.5px;
  width: 1px; background: transparent; transition: background 120ms ease; }
.dsh-plus-side-resize:hover::after,
.dsh-plus-side-resize[data-dragging="true"]::after {
  background: var(--dsw-alias-state-business-primary); }
.dsh-plus-side-resize:focus-visible { outline: none; }
.dsh-plus-side-resize:focus-visible::after {
  background: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
/* The two side Views wear the same entry as 对话: one selected entry at a time,
   business-blue label over the row's 2px bar. Their toggle state lives in that
   selection rather than in a second fill, so an open trace reads as one entry
   among the tabs. */
/* The preview column's control IS the product's compact Button, like the "…" menu
   and the sidebar opener beside it: same component, so the height, padding,
   radius, ink and hover cannot drift apart. Measured from the shipped primitive
   (index CSS ._button_1ulci_2 + ._sm_1ulci_28): height 28px, padding 0 10px,
   --dsw-radius-sm, primary ink, a 16px icon slot, --dsw-alias-interactive-bg-hover
   on hover and -active on press. An icon-only one is therefore 36px wide, which
   is what the two neighbours are. It only stayed out of line while it was
   hand-drawn: 26px, its own 6px radius, tertiary ink, and a side margin of its
   own. */
.dsh-plus-pane-toggle { flex: none; }
/* Fallback for a shell that leaves the primitives out: the same compact-Button
   metrics, hand-written, so the row still looks like one row. */
.dsh-plus-pane-toggle-fallback { box-sizing: border-box; display: inline-flex; flex: none;
  align-items: center; justify-content: center; height: 28px; padding: 0 10px; border: none;
  border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-primary); cursor: pointer; }
.dsh-plus-pane-toggle-fallback:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-plus-pane-toggle-fallback:active { background: var(--dsw-alias-interactive-bg-active); }
.dsh-plus-pane-toggle-fallback:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }

/* The subagent entry floats over the chat area's top-left corner — it takes no
   layout at all, so a pane keeps its whole height and nothing shifts when a Session
   has no catalog to show. Its absolute box is the pane body (GroupView's own
   wrapper), not the transcript: scrolling the Conversation leaves it where it is.
   The z-index is the product's floating band (above the transcript's sticky chrome
   at 6-7, below the composer seat at 9). At rest it is a pill of one opaque fill
   and NOTHING else: no border and no elevation, because every elevation token in
   this theme carries --dsw-elevation-stroke as its first shadow, i.e. a 0.5px ring
   — the very edge this control is meant not to have. The fill alone is what keeps a
   scrolling message from showing through, and the hover/press/open tints are
   layered ON that fill (background-image over background-color) rather than
   replacing it, since those tints are translucent. Inside the pill the shipped
   metrics stay: a 15px glyph in a 15px slot, a 12px count, 4px between them, 28px. */
.dsh-plus-subagents-bar { position: absolute; top: 6px; left: 10px; z-index: 8;
  display: flex; align-items: center; }
.dsh-plus-subagents-trigger { box-sizing: border-box; display: inline-flex; flex: none;
  align-items: center; gap: 4px; height: 28px; padding: 0 8px; border: none;
  border-radius: var(--dsw-radius-sm); background-color: var(--dsw-alias-bg-base);
  font-family: inherit; font-size: 12px; line-height: 18px;
  color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; cursor: pointer; }
.dsh-plus-subagents-trigger:hover,
.dsh-plus-subagents-trigger[aria-expanded="true"] { color: var(--dsw-alias-label-primary);
  background-image: linear-gradient(var(--dsw-alias-interactive-bg-hover),
    var(--dsw-alias-interactive-bg-hover)); }
.dsh-plus-subagents-trigger:active {
  background-image: linear-gradient(var(--dsw-alias-interactive-bg-active),
    var(--dsw-alias-interactive-bg-active)); }
.dsh-plus-subagents-trigger:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px; }
.dsh-plus-subagents-activity { position: relative; display: inline-flex; flex: none;
  align-items: center; justify-content: center; width: 15px; height: 15px; }
/* The child Session's variant: a way back up, wearing the parent's title the way
   the shipped breadcrumb wears an ancestor's. */
.dsh-plus-subagents-back { gap: 3px; }
.dsh-plus-subagents-back-label { display: block; max-width: 180px; overflow: hidden;
  text-overflow: ellipsis; white-space: nowrap; }
/* The shipped trigger swaps its glyph for the shared ongoing loader while a child
   runs; a 5px business-blue pulse on the glyph's corner says the same thing
   without taking the count's place. */
.dsh-plus-subagents-pulse { position: absolute; right: -1px; bottom: -1px; width: 5px;
  height: 5px; border-radius: 50%; background: var(--dsw-alias-state-business-primary);
  box-shadow: 0 0 0 1.5px var(--dsw-alias-bg-base);
  animation: dsh-plus-subagents-pulse 1.6s ease-in-out infinite; }
@keyframes dsh-plus-subagents-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .4; } }

/* The catalog itself, portaled to the body because a pane clips its own chrome:
   the product's menu surface geometry and a token for every colour. */
.dsh-plus-subagents-menu { position: fixed; z-index: 100; box-sizing: border-box;
  display: flex; flex-direction: column; padding: 6px; overflow: hidden;
  border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-elevation-prominent),
    inset 0 0 0 0.5px var(--dsw-alias-border-l1); }
.dsh-plus-subagents-menu:focus-visible { outline: none; }
.dsh-plus-subagents-menu-body { display: flex; flex-direction: column; gap: 1px;
  min-height: 0; overflow-y: auto; scrollbar-gutter: stable; }
.dsh-plus-subagents-row { box-sizing: border-box; display: flex; align-items: flex-start;
  gap: 7px; width: 100%; min-height: 40px; padding: 4px 4px 4px 7px;
  border-radius: var(--dsw-radius-md); color: var(--dsw-alias-label-primary);
  font-family: inherit; font-size: 12px; line-height: 17px; text-align: left; cursor: pointer; }
.dsh-plus-subagents-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-plus-subagents-row:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: -2px; }
/* An external execution has no local Session to open: the row stays readable and
   inert, which is what the shipped list does with it. */
.dsh-plus-subagents-row[aria-disabled="true"] { cursor: default;
  color: var(--dsw-alias-label-tertiary); }
.dsh-plus-subagents-row[aria-disabled="true"]:hover { background: transparent; }
.dsh-plus-subagents-status { display: inline-flex; flex: none; align-items: center;
  justify-content: center; width: 14px; height: 17px; }
/* Stand-in for the product's StateDot when primitives are missing. */
.dsh-plus-subagents-dot { display: block; width: 6px; height: 6px; border-radius: 50%;
  background: var(--dsw-alias-label-tertiary); }
.dsh-plus-subagents-dot[data-state="ongoing"] {
  background: var(--dsw-alias-state-business-primary); }
.dsh-plus-subagents-dot[data-state="done"] { background: var(--dsw-alias-state-success-primary); }
.dsh-plus-subagents-row-body { display: flex; flex: 1 1 auto; flex-direction: column;
  min-width: 0; }
.dsh-plus-subagents-row-label { font-size: 13px; line-height: 17px; overflow-wrap: anywhere; }
.dsh-plus-subagents-row-secondary { color: var(--dsw-alias-label-tertiary);
  overflow-wrap: anywhere; }
.dsh-plus-subagents-row-metrics { display: grid; grid-template-rows: 17px 15px; flex: none;
  color: var(--dsw-alias-label-tertiary); font-size: 10px; line-height: 15px;
  font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
.dsh-plus-subagents-aside { box-sizing: border-box; display: inline-flex; flex: none;
  align-items: center; justify-content: center; width: 28px; height: 28px; margin: 2px 0;
  padding: 6px; border: none; border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-tertiary); cursor: pointer; }
.dsh-plus-subagents-aside:hover { background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary); }
.dsh-plus-subagents-aside:focus-visible { background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary); }
.dsh-plus-subagents-notice { padding: 6px 8px; color: var(--dsw-alias-label-tertiary);
  font-size: 11px; line-height: 16px; }
.dsh-plus-subagents-notice-error { display: flex; align-items: center;
  justify-content: space-between; gap: 8px; color: var(--dsw-alias-state-error-primary); }
.dsh-plus-subagents-retry { flex: none; padding: 3px 6px; border: none;
  border-radius: var(--dsw-radius-sm); background: transparent; color: inherit;
  font-family: inherit; font-size: 11px; cursor: pointer; }
.dsh-plus-subagents-retry:hover { background: var(--dsw-alias-interactive-bg-hover); }
`

    /** Install the pane stylesheet once; its disposer removes the element. */
    function installPaneCss() {
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-desktop-plus'
      tag.dataset.dshDesktopPlusPane = ''
      tag.textContent = PANE_CSS
      document.head.appendChild(tag)
      return () => { try { tag.remove() } catch { /* already gone */ } }
    }

    /**
     * Resolve one `label` option the way the slot ledger does: a localized
     * string, a thunk that produces one, or the identity as the last resort.
     * @param raw - the registration's label option.
     * @returns the display string, or undefined when nothing usable is there.
     */
    function slotLabel(raw) {
      try {
        if (typeof raw === 'function') {
          const value = raw()
          if (typeof value === 'string' && value !== '') return value
        } else if (typeof raw === 'string' && raw !== '') {
          return raw
        }
      } catch { /* an unbound locale seat falls back to the identity */ }
      return undefined
    }

    /** Whether the developer-tools Views (Trajectory) are switched on. */
    function developerTools() {
      try {
        return ctx.get('configForms')?.developerTools?.enabled?.getSnapshot?.() !== false
      } catch { return true }
    }

    /**
     * Registered Conversation Views, in the product's own order.
     *
     * Read from the slot ledger, which keeps every pane showing a View another
     * plugin registers exactly as the shipped header does. The roster is empty
     * when the ledger is out of reach, and the pane then skips the tab row, which
     * is what the product does for a single View.
     * @returns View ids and resolved labels.
     */
    function conversationViews() {
      const out = []
      const tools = developerTools()
      let entries = []
      try {
        const roster = ctx.slots.entriesOfSlot('conversation.view')
        entries = Array.isArray(roster) ? roster : []
      } catch { entries = [] }
      for (const entry of entries) {
        const id = entry?.options?.id
        if (typeof id !== 'string' || id === '') continue
        if (!tools && id === TRAJECTORY_VIEW_ID) continue
        out.push({ id, label: slotLabel(entry.options.label) ?? id })
      }
      return out
    }

    /**
     * The View one pane shows: its own choice while that View is still
     * registered, Chat otherwise, since a stale id would render an empty
     * occurrence and the product falls back the same way.
     * @param group - the pane.
     * @param views - the current roster.
     * @returns the View id to address.
     */
    function currentView(group, views) {
      const chosen = viewOf.get(group.id)
      if (typeof chosen === 'string' && views.some(view => view.id === chosen)) return chosen
      if (views.some(view => view.id === CHAT_VIEW_ID)) return CHAT_VIEW_ID
      return views[0]?.id ?? CHAT_VIEW_ID
    }

    function selectPaneView(groupId, viewId) {
      viewOf.set(groupId, viewId)
      notify()
    }

    /* ---------- side column ---------- */

    /**
     * The pane's side column, read once and kept in memory.
     *
     * One column for the whole workspace, not one per pane: the product's own
     * preview column works the same way, and a trace the reader opened is a
     * fact about the work they are doing rather than about one grid cell. It
     * holds every View the reader opened, one tab each, so a trace and a cost
     * table can be read against the same Conversation side by side. The stored
     * record is validated against the current roster, so a View that left the
     * roster (developer tools off, plugin removed) gives up its tab and no empty
     * occurrence renders.
     */
    let side = null

    /**
     * The ceiling the column is held under: the box it is pinned inside.
     *
     * A trace and a cost table both read better the wider they get — more of a
     * request per line, no wrapped tool names in the cost columns — so the
     * column carries no width of its own. The only limit left is physical: it
     * may grow until it fills the workspace it is anchored to, and no further,
     * because past that edge there is nothing but the window frame. Measured
     * from the column's own parent, which is that box; Infinity while nothing
     * is mounted (a stored width is then taken as written).
     * @returns the widest this column may currently be, in CSS pixels.
     */
    function sideWidthCeiling() {
      const column = typeof document === 'undefined' ? null : document.querySelector('.dsh-plus-side')
      const box = column === null ? null : column.parentElement
      const available = box === null ? 0 : box.clientWidth
      return available > SIDE_MIN_WIDTH ? available : Number.POSITIVE_INFINITY
    }

    /**
     * @param value - wanted width in CSS pixels.
     * @param ceiling - widest allowed; defaults to the box the column sits in.
     * @returns the width to apply, never below the minimum.
     */
    function clampSideWidth(value, ceiling) {
      if (!Number.isFinite(value)) return SIDE_DEFAULT_WIDTH
      const max = typeof ceiling === 'number' ? ceiling : sideWidthCeiling()
      return Math.max(SIDE_MIN_WIDTH, Math.min(max, Math.round(value)))
    }

    function sideState() {
      if (side !== null) return side
      side = { view: null, width: SIDE_DEFAULT_WIDTH }
      try {
        const raw = localStorage.getItem(SIDE_STORE_KEY)
        const parsed = raw === null ? null : JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object') {
          // One View at a time. A record written while the column briefly held a
          // set comes back as its first entry.
          const wanted = typeof parsed.view === 'string'
            ? parsed.view
            : (Array.isArray(parsed.views) ? parsed.views[0] : null)
          if (SIDE_VIEW_IDS.includes(wanted)) side.view = wanted
          side.width = clampSideWidth(Number(parsed.width))
        }
      } catch { /* no storage, or an older record: the defaults stand */ }
      return side
    }

    function sideView() { return sideState().view }
    function sideWidth() { return sideState().width }

    function storeSide() {
      try { localStorage.setItem(SIDE_STORE_KEY, JSON.stringify(sideState())) } catch { /* read-only profile */ }
    }

    function setSideWidth(value) {
      sideState().width = clampSideWidth(value)
      storeSide()
      notify()
    }

    /**
     * Open one View in the side column, or close the column when it is the one
     * already there — the same button is both gestures, like the preview's. The
     * two Views are mutually exclusive: a column holds one of them, so opening
     * the other replaces it rather than sitting beside it.
     * @param viewId - the View to show or close.
     */
    function toggleSideView(viewId) {
      const state = sideState()
      state.view = state.view === viewId ? null : viewId
      storeSide()
      notify()
    }

    /**
     * The label the ledger gives one View, or null while it is not registered.
     * @param viewId - View id.
     * @returns its display label, or null.
     */
    function viewLabel(viewId) {
      for (const item of conversationViews()) if (item.id === viewId) return item.label
      return null
    }

    /**
     * A Session and its subagent ancestry, newest last: the shipped header shows
     * the same chain, and a pane says `父 / 子` the same way.
     * @param sessionId - the pane's Session.
     * @returns Session ids from the outermost ancestor to the pane's own.
     */
    function ancestryOf(sessionId) {
      const chain = []
      const seen = new Set()
      let cursor = sessionId
      while (typeof cursor === 'string' && cursor !== '' && !seen.has(cursor)) {
        seen.add(cursor)
        const row = rowOf(cursor)
        if (row === undefined) break
        chain.unshift(cursor)
        if (row.origin !== 'subagent') break
        cursor = row.parentId
      }
      return chain.length > 0 ? chain : [sessionId]
    }
    /**
     * The way back into a collapsed right sidebar.
     *
     * The shipped control is `sidebar-right`'s `ExpandButton`, registered into
     * `conversation.session.header.corner` — a slot this panel leaves unrendered,
     * so a split workspace needs an opener of its own. It drives the same service
     * the shipped button drives and keeps its rule: the opener shows while the
     * panel is collapsed, since the panel closes itself from its own chrome.
     *
     * The panel is a single column, so one opener serves the whole workspace: it
     * rides the action row of the pane that owns the workspace's top-right
     * corner, at the far right of that title bar, where an editor group keeps its
     * own actions. It used to hold a 30px row across the top of the workspace;
     * that row is gone, so the panes keep the height and the button comes and
     * goes without moving anything.
     */
    function SidebarOpener() {
      let service = null
      try {
        const candidate = ctx.get('sidebarRight')
        if (candidate !== undefined && typeof candidate.toggleExpanded === 'function') service = candidate
      } catch { service = null }
      let collapsed = service !== null
      if (collapsed) {
        try {
          collapsed = typeof service.isExpanded !== 'function' || service.isExpanded() === false
        } catch { collapsed = false }
      }
      if (!collapsed) return null
      const label = text('paneSidebar')
      const open = event => {
        event.stopPropagation()
        try {
          ctx.get('sidebarRight').toggleExpanded()
        } catch (error) {
          report({ phase: 'split-sidebar-open-failed', error: String(error?.message ?? error) })
        }
        notify()
      }
      const Button = primitives === null ? null : primitives.Button
      const Icon = primitives === null ? null : primitives.IconPanelLeftOutlineRegular
      // Either may be a plain function or a forwardRef object; anything else means
      // the shell's primitives differ from the ones this chunk was written against.
      const drawable = value => typeof value === 'function' || (typeof value === 'object' && value !== null)
      if (drawable(Button) && drawable(Icon)) {
        // The same compact Button the neighbouring "More" action renders: one
        // size, one hover fill, one radius, so the row reads as one row.
        return h(Button, {
          size: 'sm',
          icon: h(Icon, { className: 'dsh-plus-sidebar-opener-icon' }),
          className: 'dsh-plus-sidebar-opener',
          'data-dsh-plus-sidebar-opener': '',
          'data-window-drag-exclude': '',
          title: label,
          'aria-label': label,
          onClick: open,
        })
      }
      return h('button', {
        type: 'button',
        className: 'dsh-plus-sidebar-opener-fallback',
        'data-dsh-plus-sidebar-opener': '',
        'data-window-drag-exclude': '',
        title: label,
        'aria-label': label,
        onClick: open,
      }, h('svg', {
        width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
        'aria-hidden': 'true',
      },
      h('rect', { x: 1.8, y: 2.8, width: 12.4, height: 10.4, rx: 2 }),
      h('path', { d: 'M9.7 2.8v10.4' }),
      ))
    }

    /**
     * The pane that owns the workspace's top-right corner.
     *
     * A row split puts `b` on the right, a column split puts `a` on top, so
     * descending by that rule lands on the leaf whose title bar is the corner
     * one — wherever the tree nests it.
     * @param node - the split tree's root.
     * @returns that pane's id, or null for no tree.
     */
    function cornerGroupId(node) {
      let cursor = node
      while (cursor !== null && cursor !== undefined && cursor.type !== 'group') {
        cursor = cursor.dir === 'row' ? cursor.b : cursor.a
      }
      return cursor === null || cursor === undefined ? null : cursor.id
    }

    /**
     * The pane header's utility seat, bound to the pane's own Session.
     *
     * reference — the same binding the tab body uses, so the pane takes one retain.
     * What lands in the seat stays with the contributors: each one registers
     * against the slot name (see PANE_UTILITY_SLOT).
     */
    function PaneUtilities({ sessionId, seat }) {
      const reference = typeof sessionId === 'string' && sessionId !== '' ? acquire(sessionId) : undefined
      if (seat.provider === null || typeof seat.renderSlot !== 'function' || reference === undefined) return null
      return h(seat.provider, { session: reference }, seat.renderSlot(PANE_UTILITY_SLOT, {}))
    }

    /**
     * The preview column's one control, and the only place it can live now.
     *
     * The column lost its own header and footer, so this button is where a
     * reader opens and closes it — in the pane header, immediately left of the
     * "…" menu, i.e. where an editor group keeps its own view actions. The
     * column itself is portaled into the conversation and cannot be handed
     * props, so both sides meet on the entry's shared `previewCollapsed` store.
     * @returns {React.ReactElement | null} the toggle, or null while the store is absent.
     */
    function PreviewToggle() {
      const store = runtime === null ? null : runtime.previewCollapsed
      if (store === null || store === undefined || typeof store.toggle !== 'function') return null
      const collapsed = store.read()
      const label = text(collapsed ? 'previewExpand' : 'previewCollapse')
      const Button = primitives === null ? null : primitives.Button
      const Icon = primitives === null
        ? null
        : collapsed ? primitives.IconChevronLeftOutlineRegular : primitives.IconChevronRightOutlineRegular
      const drawable = value => typeof value === 'function' || (typeof value === 'object' && value !== null)
      const shared = {
        'data-collapsed': collapsed ? 'true' : 'false',
        'data-dsh-plus-pane-toggle': '',
        title: label,
        'aria-label': label,
        'aria-pressed': collapsed ? 'false' : 'true',
      }
      // The same compact Button the neighbouring "…" menu and the sidebar opener
      // render — not a look-alike: one height, one padding, one radius, one ink,
      // one hover, so the three read as one row. Only when the shell withholds
      // the primitives does the hand-written fallback draw the same metrics.
      if (drawable(Button) && drawable(Icon)) {
        return h(Button, {
          ...shared,
          size: 'sm',
          icon: h(Icon),
          className: 'dsh-plus-pane-toggle',
          onClick() { store.toggle() },
        })
      }
      return h('button', {
        ...shared,
        type: 'button',
        className: 'dsh-plus-pane-toggle-fallback',
        onClick() { store.toggle() },
      }, h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 },
        h('path', { d: collapsed ? 'M9.5 4 6 8l3.5 4' : 'M6.5 4 10 8l-3.5 4' })))
    }

    /**
     * The action row's View tabs, in the roster's own order. The preview column's
     * button rides beside the "…" menu: it opens a column rather than switching
     * the body.
     *
     * A View that lives in the side column is a toggle rather than a switch, so
     * the Conversation stays on screen while the trace or the cost table opens
     * beside it; Chat and any View another plugin registers keep the shipped
     * switch behaviour.
     * @param group - the pane.
     * @param views - current View roster.
     * @param view - the View this pane's body draws.
     * @returns the keyed buttons.
     */
    function paneActionNodes(group, views, view) {
      const out = []
      // Exactly one entry reads as selected. An open side View owns that slot:
      // the Conversation is still on screen beside it, but the reader is looking
      // at the trace, so marking both would leave two blue bars for one choice.
      const aside = sideView()
      for (const item of views) {
        if (views.length > 1) {
          const isAside = SIDE_VIEW_IDS.includes(item.id)
          const selected = aside === null ? item.id === view : item.id === aside
          out.push(h('button', {
            key: item.id,
            type: 'button',
            role: 'tab',
            'aria-selected': selected,
            className: 'dsh-plus-pane-view',
            ...(isAside ? { 'data-side': '', title: text('sideToggle', { label: item.label }) } : {}),
            onClick() {
              if (isAside) { toggleSideView(item.id); return }
              // Back to a body View: the column has nothing left to say.
              if (aside !== null) toggleSideView(aside)
              selectPaneView(group.id, item.id)
            },
          }, h('span', {
            style: { display: 'block', maxWidth: 88, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
          }, item.label)))
        }
      }
      return out
    }

    /* ---------- subagents ---------- */

    /**
     * Address one subagent Conversation for the right sidebar.
     *
     * The query repeats the routing facts the sidebar needs to restore the address
     * after a reload: which Session is the parent and which of the three modes the
     * child was created in. Everything else about the tab belongs to the product.
     * @param {{parentSessionId: string, childSessionId: string, mode: string}} address - durable direct-parent address.
     * @returns {string} the canonical resource address.
     */
    function subagentChatAddress(address) {
      const query = new URLSearchParams({ parent: address.parentSessionId, mode: address.mode })
      return SUBAGENT_CHAT_ADDRESS + encodeURIComponent(address.childSessionId) + '?' + query
    }

    /**
     * The Session this pane's Session is a subagent child of, if it is one.
     *
     * Two sources, most authoritative first: the sessions service resolves a
     * listed child's durable direct-parent address without opening anything, and
     * the roster row keeps the parent it arrived with. A root Conversation answers
     * neither, which is what keeps the back control off ordinary Sessions.
     * @param {string} sessionId - the Session the pane shows.
     * @returns {string | undefined} the parent's id.
     */
    function subagentParentOf(sessionId) {
      const service = sessions()
      try {
        const address = service?.subagentAddress?.(sessionId)
        if (address !== undefined && address !== null && typeof address.parentSessionId === 'string') {
          return address.parentSessionId
        }
      } catch { /* fall through to the roster */ }
      const row = service?.list?.getSnapshot?.()?.byId?.[sessionId]
      return row?.origin === 'subagent' && typeof row.parentId === 'string' ? row.parentId : undefined
    }

    /**
     * One Session's direct subagent catalog, read the way the shipped header
     * trigger reads it.
     *
     * The projection owns membership; live activity comes from the unified UI
     * status first and the roster row second, because an unopened child has only
     * the roster's answer. An 'idle' read whose value already arrived is 'ready',
     * exactly as the product folds it: the state that matters is whether anything
     * is known, not who asked.
     * @param {object} projections - `projectionsBySession` from the session roster.
     * @param {object} summaries - `byId` from the session roster.
     * @param {Map} statuses - the unified UI status snapshot.
     * @param {string} sessionId - the Session whose children these are.
     * @returns {{state: string, error: unknown, entries: object[]} | undefined} the catalog, or undefined before it is read.
     */
    function subagentCatalogOf(projections, summaries, statuses, sessionId) {
      const snapshot = projections === null || projections === undefined ? undefined : projections[sessionId]
      if (snapshot === undefined || snapshot === null) return undefined
      const projected = snapshot.values === undefined ? undefined : snapshot.values.subagentCatalog
      const state = snapshot.state === 'idle'
        ? (projected === undefined ? 'idle' : 'ready')
        : (snapshot.state === 'migration-required' && projected !== undefined ? 'ready' : snapshot.state)
      const isRunning = id => (statuses !== null && statuses !== undefined && typeof statuses.get === 'function'
        ? statuses.get(id)?.running
        : undefined) ?? summaries?.[id]?.running
      return {
        state,
        error: snapshot.error,
        entries: (projected ?? []).map(entry => ({
          ...entry,
          activity: isRunning(entry.id) === true ? 'running' : 'inactive',
        })),
      }
    }

    /**
     * The four disjoint durable provider-usage buckets, summed the way the
     * conversation stats strip sums them.
     * @param {object} usage - a `tokenUsage` projection value.
     * @returns {number | undefined} the total, or undefined before any usage is known.
     */
    function tokenTotal(usage) {
      if (usage === undefined || usage === null) return undefined
      return usage.uncachedInputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens
    }

    /**
     * A token count in the compact shape the stats strip writes: 812, 1.2K, 3.4M.
     * @param {number} value - token total.
     * @returns {string} the display string.
     */
    function formatTokens(value) {
      const scaled = next => (next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10))
      if (value < 1000) return String(value)
      if (value < 1000000) return text('subagentThousand', { value: scaled(value / 1000) })
      return text('subagentMillion', { value: scaled(value / 1000000) })
    }

    /**
     * Active-turn time for one catalog row, from its own `subagentTiming`
     * projection.
     *
     * The settled total plus the open turn: up to now while the child is running,
     * and up to the projection's own cut once it is not — a stopped child freezes
     * at the last event folded into the projection rather than at the clock.
     * @param {object} summary - the child's roster row.
     * @param {string} activity - 'running' or 'inactive'.
     * @param {number} now - the ticker's current time.
     * @returns {number | undefined} milliseconds, or undefined without a projection.
     */
    function subagentTiming(summary, activity, now) {
      const timing = summary?.projectionValues?.subagentTiming
      if (timing === undefined || timing === null) return undefined
      if (timing.active === undefined) return timing.settledMs
      const end = activity === 'running' ? now : timing.active.through
      return timing.settledMs + Math.max(0, end - timing.active.since)
    }

    /**
     * One duration in seconds, minutes, hours and days.
     * @param {number} ms - elapsed milliseconds.
     * @returns {{days: number, hours: number, minutes: number, seconds: number, totalHours: number, totalMinutes: number}} the parts.
     */
    function durationParts(ms) {
      const totalSeconds = Math.floor(Math.max(0, ms) / 1000)
      const totalMinutes = Math.floor(totalSeconds / 60)
      const totalHours = Math.floor(totalMinutes / 60)
      return {
        days: Math.floor(totalHours / 24),
        hours: totalHours % 24,
        minutes: totalMinutes % 60,
        seconds: totalSeconds % 60,
        totalHours,
        totalMinutes,
      }
    }

    /**
     * One duration, losing precision as it grows: 42s, 3m 07s, 2h 05m 09s.
     * @param {number} ms - elapsed milliseconds.
     * @returns {string} the display string.
     */
    function formatDuration(ms) {
      const parts = durationParts(ms)
      const pad = value => String(value).padStart(2, '0')
      if (parts.days > 0) return text('subagentDays', { d: parts.days, h: parts.hours })
      if (parts.totalHours > 0) {
        return text('subagentHours', { h: parts.totalHours, m: pad(parts.minutes), s: pad(parts.seconds) })
      }
      if (parts.totalMinutes > 0) return text('subagentMinutes', { m: parts.totalMinutes, s: pad(parts.seconds) })
      return text('subagentSeconds', { s: parts.seconds })
    }

    /**
     * A glyph out of the product's own icon set, or the stand-in drawn here.
     *
     * Primitives are a platform singleton, so the same icon the shipped header
     * uses is reachable from this chunk; a shell that omits them still gets the
     * hand-drawn shape rather than a hole in the row.
     * @param {string} name - the primitives icon export.
     * @param {number} size - pixel size.
     * @param {object} standIn - the element to draw when primitives are absent.
     * @returns {object} the element.
     */
    function shellIcon(name, size, standIn) {
      const Icon = primitives === null ? null : primitives[name]
      const drawable = typeof Icon === 'function' || (typeof Icon === 'object' && Icon !== null)
      return drawable ? h(Icon, { size }) : standIn
    }

    /** Two figures, for the entry itself: the shipped `IconUsersOutlineRegular`'s shape. */
    function UsersGlyph() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('circle', { cx: 6, cy: 5.2, r: 2.2 }),
      h('path', { d: 'M2.2 13c0-2.1 1.7-3.6 3.8-3.6s3.8 1.5 3.8 3.6' }),
      h('path', { d: 'M10.6 3.4a2.2 2.2 0 0 1 0 4.2' }),
      h('path', { d: 'M11.6 9.6c1.4.4 2.4 1.7 2.4 3.4' }),
      )
    }

    /** A chevron for "open it over there" or "go back", in the icon set's 16px box. */
    function ChevronGlyph(direction) {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
      },
      h('path', { d: direction === 'left' ? 'M10 3.5L5.5 8 10 12.5' : 'M6 3.5L10.5 8 6 12.5' }),
      )
    }

    /**
     * One catalog row's status marker: running, done, or idle.
     *
     * The product's `StateDot` draws the spinner for a running child and the plain
     * dot otherwise, so the same three states mean here what they mean there.
     * @param {string} state - 'ongoing', 'done' or 'idle'.
     * @returns {object} the element.
     */
    function statusDot(state) {
      const Dot = primitives === null ? null : primitives.StateDot
      const drawable = typeof Dot === 'function' || (typeof Dot === 'object' && Dot !== null)
      return drawable
        ? h(Dot, { state })
        : h('span', { className: 'dsh-plus-subagents-dot', 'data-state': state, 'aria-hidden': 'true' })
    }

    /**
     * The shipped subagent catalog entry, redrawn into a pane's tab strip.
     *
     * The product's trigger is an entry in `conversation.session.header.actions`,
     * which belongs to `main.conversation` — the same ownership that leaves this
     * panel drawing its own chrome. What *is* reachable is everything that entry
     * runs on: `useSessions` for the roster and the shared projections,
     * `useSessionStatus` for live activity, `uiWorkspace.openSession(address)` to
     * navigate, and `sidebarRight.openResource` for the aside. So the entry is
     * redrawn on the product's own data and its own navigation, and the rules stay
     * the shipped ones: a Session without a catalog shows nothing at all rather than
     * a count of zero. A child Session is the one case the product answers in its
     * lineage slot instead — this chrome has no lineage, so there the entry becomes
     * the way back up to the parent.
     *
     * It sits at the strip's leading edge — the pane's top-left corner — so it
     * keeps the relationship the shipped header gives it: the first thing in the
     * row, ahead of the titles.
     * @param {object} props - the tab's Session id plus the two root-scope framework props.
     * @returns {object | null} the entry, or null when this shell cannot support it.
     */
    function SubagentEntry(props) {
      // Both hooks are root-scope framework props; a shell that leaves them out
      // gets no entry rather than a broken one. The check lives here, before any
      // hook runs, so the seat below always calls its hooks unconditionally.
      if (typeof props.useSessions === 'function' && typeof props.useSessionStatus === 'function') {
        return h(SubagentSeat, props)
      }
      // Reported once: "the entry is missing" and "this shell never handed the
      // hooks over" look identical on screen, and only one of them is this chunk's.
      if (!subagentProbe) {
        subagentProbe = true
        report({
          phase: 'split-subagents-unsupported',
          useSessions: typeof props.useSessions,
          useSessionStatus: typeof props.useSessionStatus,
        })
      }
      return null
    }

    /**
     * The catalog entry's stateful half: catalog, trigger, and its panel.
     * @param {object} props - see `SubagentEntry`.
     * @returns {object | null} the entry, or null while there is nothing to list.
     */
    function SubagentSeat({ sessionId, useSessions, useSessionStatus }) {
      const projections = useSessions(state => state.projectionsBySession)
      const summaries = useSessions(state => state.byId)
      const statuses = useSessionStatus(value => value)
      const [open, setOpen] = React.useState(false)
      const [now, setNow] = React.useState(() => Date.now())
      const [box, setBox] = React.useState(null)
      const trigger = React.useRef(null)
      const menu = React.useRef(null)
      const focused = React.useRef(false)

      const catalog = typeof sessionId === 'string' ? subagentCatalogOf(projections, summaries, statuses, sessionId) : undefined
      const entries = catalog === undefined ? [] : catalog.entries
      const running = entries.filter(entry => entry.activity === 'running').length
      // A child Session shows the way back rather than its own catalog: the shipped
      // header puts ancestry in the lineage slot, this chrome has no lineage, and
      // without that control opening a child would be a one-way trip.
      const parent = typeof sessionId === 'string' ? subagentParentOf(sessionId) : undefined
      const child = parent !== undefined
      const failed = catalog !== undefined && catalog.state === 'error'
      const visible = child || (catalog !== undefined && (failed || entries.length > 0))

      /**
       * Read one Session's projections, reporting a refusal instead of throwing.
       * @param {string} id - the Session to read.
       * @returns {Promise<void>} completion of this read.
       */
      const refreshLevel = id => {
        const service = sessions()
        if (service === undefined || service === null || typeof service.refreshProjections !== 'function') return Promise.resolve()
        let pending
        try { pending = service.refreshProjections(id) } catch (error) {
          report({ phase: 'split-subagents-prepare-failed', error: String(error?.message ?? error).slice(0, 200) })
          return Promise.resolve()
        }
        return Promise.resolve(pending).catch(error => {
          report({ phase: 'split-subagents-prepare-failed', error: String(error?.message ?? error).slice(0, 200) })
        })
      }

      /**
       * Read one level of the catalog, the way the shipped trigger does on open:
       * the parent's own projections first, then each local child's.
       *
       * The children's own projections are what carry a row's token total and
       * elapsed time, and nothing else asks for them: an unopened sibling has a
       * roster row and no values until this read. Failures stay quiet — a row that
       * cannot say how much it spent is still a row you can open.
       * @param {string} id - the Session whose level to read.
       */
      const prepareLevel = id => {
        refreshLevel(id).then(() => {
          const service = sessions()
          const state = service !== undefined && typeof service.list?.getSnapshot === 'function'
            ? service.list.getSnapshot()
            : undefined
          const parent = state?.projectionsBySession?.[id]
          for (const entry of parent?.values?.subagentCatalog ?? []) {
            if (entry.mode === 'external') continue
            const row = state?.byId?.[entry.id]
            const branch = state?.projectionsBySession?.[entry.id]
            if (row?.formatStatus === 'migration-required') continue
            if (branch?.state === 'migration-required' || branch?.state === 'error') continue
            void refreshLevel(entry.id)
          }
        })
      }

      /**
       * Open one child the way the shipped trigger opens it: the product's own
       * navigation with the exact address, so the shell decides what current means
       * and this workspace's panes follow it in their usual turn.
       * @param {object} entry - the catalog row.
       */
      const openChild = entry => {
        setOpen(false)
        try {
          const navigation = ctx.get('uiWorkspace')
          if (navigation === undefined || typeof navigation.openSession !== 'function') return
          navigation.openSession({ parentSessionId: sessionId, childSessionId: entry.id, mode: entry.mode })
        } catch (error) {
          report({ phase: 'split-subagent-open-failed', error: String(error?.message ?? error).slice(0, 200) })
        }
      }

      /**
       * Go back up one level.
       *
       * The parent is an ordinary Conversation, so the product's own navigation
       * takes it and this workspace's focused pane follows in its usual turn — no
       * special case on either side.
       * @param {string} id - the parent Session.
       */
      const openParent = id => {
        try {
          const navigation = ctx.get('uiWorkspace')
          if (navigation === undefined || typeof navigation.openSession !== 'function') return
          navigation.openSession(id)
        } catch (error) {
          report({ phase: 'split-subagent-parent-failed', error: String(error?.message ?? error).slice(0, 200) })
        }
      }

      /**
       * Open one child beside the Conversation instead, in the right sidebar's own
       * chat tab, so the pane keeps what it was showing.
       * @param {object} entry - the catalog row.
       */
      const openChildAside = entry => {
        setOpen(false)
        try {
          const sidebar = ctx.get('sidebarRight')
          if (sidebar === undefined || typeof sidebar.openResource !== 'function') return
          sidebar.openResource(
            subagentChatAddress({ parentSessionId: sessionId, childSessionId: entry.id, mode: entry.mode }),
            { kind: 'subagentchat', preferNewPane: true },
          )
        } catch (error) {
          report({ phase: 'split-subagent-aside-failed', error: String(error?.message ?? error).slice(0, 200) })
        }
      }

      // Switching the pane's tab changes whose children these are, so a panel that
      // stayed up would be listing one Session's rows beside another's title.
      React.useEffect(() => { setOpen(false) }, [sessionId])

      // A pane filled by a drag never went through the product's own open, so
      // nothing has read this Session's projections yet and the entry has no count
      // to show. One read fills it; the guard stops a refused read from asking
      // again on every frame, and the panel's own open and retry stay the way to
      // ask a second time.
      const warmed = React.useRef(null)
      React.useEffect(() => {
        if (typeof sessionId !== 'string' || child || catalog !== undefined) return
        if (warmed.current === sessionId) return
        warmed.current = sessionId
        void refreshLevel(sessionId)
      }, [sessionId, child, catalog])

      // A catalog that empties while its panel is open closes the panel: the entry
      // itself is about to disappear, and a floating list of nothing has no owner.
      React.useEffect(() => {
        if (!visible && open) setOpen(false)
      }, [visible, open])

      // The panel is portaled to the body, so it cannot inherit the strip's
      // position: it measures the trigger once per opening and follows the window
      // while it is up, keeping 16px of window inset on the side left of room.
      React.useLayoutEffect(() => {
        if (!open) return undefined
        const place = () => {
          const node = trigger.current
          if (node === null || node === undefined) return
          const rect = node.getBoundingClientRect()
          const width = Math.min(340, Math.max(220, window.innerWidth - 32))
          const left = Math.max(16, Math.min(rect.left, window.innerWidth - width - 16))
          const top = rect.bottom + 5
          setBox({ left, top, width, maxHeight: Math.max(160, window.innerHeight - top - 16) })
        }
        place()
        window.addEventListener('resize', place)
        window.addEventListener('scroll', place, true)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('scroll', place, true)
        }
      }, [open])

      // The panel takes focus when it first appears, so arrow keys and Escape work
      // without a second gesture; a resize must not pull focus back into it.
      React.useEffect(() => {
        if (!open) { focused.current = false; return }
        if (box === null || focused.current) return
        focused.current = true
        const node = menu.current
        if (node !== null && node !== undefined && typeof node.focus === 'function') node.focus()
      }, [open, box])

      // Dismissal is the product's own two gestures: a pointer anywhere else, or
      // Escape. Escape inside the panel hands focus back to the trigger.
      React.useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (!(target instanceof Node)) return
          if (trigger.current?.contains(target) === true) return
          if (menu.current?.contains(target) === true) return
          setOpen(false)
        }
        const onKeyDown = event => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          const inside = menu.current?.contains(document.activeElement) === true
          setOpen(false)
          if (inside) queueMicrotask(() => { trigger.current?.focus?.() })
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      // An elapsed time is only live while a child is running: a closed panel and an
      // idle catalog both release the clock.
      React.useEffect(() => {
        if (!open || running === 0) return undefined
        const timer = window.setInterval(() => { setNow(Date.now()) }, 1000)
        return () => { window.clearInterval(timer) }
      }, [open, running])

      if (!visible) return null

      if (child) {
        const parentTitle = summaries?.[parent]?.displayTitle ?? summaries?.[parent]?.title
        const parentLabel = typeof parentTitle === 'string' && parentTitle !== ''
          ? parentTitle
          : text('subagentParent')
        const backLabel = text('subagentBack', { title: parentLabel })
        return h('div', { className: 'dsh-plus-subagents-bar', 'data-dsh-plus-subagents': 'parent' },
          h('button', {
            type: 'button',
            className: 'dsh-plus-subagents-trigger dsh-plus-subagents-back',
            'data-window-drag-exclude': '',
            'aria-label': backLabel,
            title: backLabel,
            onClick() { openParent(parent) },
          },
          shellIcon('IconChevronLeftOutlineRegular', 14, ChevronGlyph('left')),
          h('span', { className: 'dsh-plus-subagents-back-label' }, parentLabel),
          ),
        )
      }

      const label = text(running > 0 ? 'subagentEntryRunning' : 'subagentEntryCount', { n: entries.length })
      const rows = entries.map(entry => {
        const summary = summaries?.[entry.id]
        const external = entry.mode === 'external'
        const completed = !external
          && entry.activity === 'inactive'
          && summary?.projectionValues?.subagentTiming?.lastTurnCompleted === true
        const name = entry.mode === 'continuable' || entry.mode === 'external'
          ? (entry.name ?? entry.id)
          : entry.id
        const description = entry.label || summary?.title
        const primary = description || name
        const mode = external
          ? text('subagentModeExternal')
          : entry.mode === 'unknown'
            ? text('subagentModeUnknown')
            : entry.mode === 'one-shot' ? text('subagentModeOneShot') : text('subagentModeContinuable')
        const activity = external
          ? undefined
          : entry.activity === 'running'
            ? text('subagentRunning')
            : completed ? text('subagentCompleted') : text('subagentInactive')
        const secondary = [description ? name : undefined, mode, activity]
          .filter(value => value !== undefined && value !== '')
          .join(' \u00b7 ')
        const tokens = tokenTotal(summary?.projectionValues?.tokenUsage)
        const elapsed = subagentTiming(summary, entry.activity, now)
        const tokenLabel = tokens === undefined ? undefined : text('subagentTokens', { value: formatTokens(tokens) })
        const durationLabel = elapsed === undefined ? undefined : formatDuration(elapsed)
        const metrics = [tokenLabel, durationLabel].filter(value => value !== undefined)
        const marker = statusDot(external
          ? 'idle'
          : entry.activity === 'running' ? 'ongoing' : completed ? 'done' : 'idle')
        return h('div', {
          key: entry.id,
          className: 'dsh-plus-subagents-row',
          role: 'menuitem',
          tabIndex: external ? -1 : 0,
          ...(external ? { 'aria-disabled': 'true' } : {}),
          title: [primary, secondary].filter(value => value !== '').join(' \u2014 '),
          onClick: external ? undefined : () => { openChild(entry) },
          onKeyDown(event) {
            if (external) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            openChild(entry)
          },
        },
        h('span', { className: 'dsh-plus-subagents-status', 'aria-hidden': 'true' }, marker),
        h('span', { className: 'dsh-plus-subagents-row-body' },
          h('span', { className: 'dsh-plus-subagents-row-label' }, primary),
          secondary === '' ? null : h('span', { className: 'dsh-plus-subagents-row-secondary' }, secondary),
        ),
        metrics.length === 0
          ? null
          : h('span', { className: 'dsh-plus-subagents-row-metrics' },
            tokenLabel === undefined ? null : h('span', null, tokenLabel),
            durationLabel === undefined
              ? null
              : h('span', { title: text('subagentDuration', { duration: durationLabel }) }, durationLabel),
          ),
        external
          ? null
          : h('button', {
            type: 'button',
            className: 'dsh-plus-subagents-aside',
            title: text('subagentOpenAside'),
            'aria-label': text('subagentOpenAsideLabel', { label: primary }),
            onClick(event) {
              event.preventDefault()
              event.stopPropagation()
              openChildAside(entry)
            },
            onKeyDown(event) { event.stopPropagation() },
          }, shellIcon('IconChevronRightOutlineRegular', 14, ChevronGlyph())),
        )
      })

      const notices = failed
        ? [h('div', { key: 'error', className: 'dsh-plus-subagents-notice dsh-plus-subagents-notice-error', role: 'alert' },
          h('span', null, catalog.error?.message ?? text('subagentFailed')),
          h('button', {
            key: 'retry',
            type: 'button',
            className: 'dsh-plus-subagents-retry',
            onClick() { prepareLevel(sessionId) },
          }, text('subagentRetry')),
        )]
        : entries.length === 0
          ? [h('div', { key: 'empty', className: 'dsh-plus-subagents-notice' },
            text(catalog.state === 'idle' ? 'subagentIdle' : 'subagentEmpty'))]
          : []

      const domain = runtime === null ? null : (typeof runtime.reactDOM === 'function' ? runtime.reactDOM() : null)
      const panel = open && box !== null && domain !== null
        ? domain.createPortal(h('div', {
          ref: menu,
          className: 'dsh-plus-subagents-menu',
          role: 'dialog',
          tabIndex: -1,
          'aria-label': text('subagentMenu'),
          'data-dsh-plus-subagents-menu': '',
          style: { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', maxHeight: box.maxHeight + 'px' },
          onKeyDown(event) {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            event.preventDefault()
            const items = Array.from(menu.current?.querySelectorAll('[role=\"menuitem\"]:not([aria-disabled=\"true\"])') ?? [])
            if (items.length === 0) return
            const index = items.indexOf(document.activeElement)
            const next = event.key === 'ArrowDown'
              ? (index + 1) % items.length
              : (index <= 0 ? items.length - 1 : index - 1)
            items[next]?.focus?.()
          },
        },
        ...notices,
        rows.length === 0 ? null : h('div', { className: 'dsh-plus-subagents-menu-body', role: 'menu', 'aria-label': text('subagentMenu') }, ...rows),
        ), document.body)
        : null

      return h('div', { className: 'dsh-plus-subagents-bar', 'data-dsh-plus-subagents': '' },
        h('button', {
          ref: trigger,
          type: 'button',
          className: 'dsh-plus-subagents-trigger',
          'data-window-drag-exclude': '',
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          'aria-label': label,
          title: label,
          onClick() {
            if (open) {
              setOpen(false)
              queueMicrotask(() => { trigger.current?.focus?.() })
              return
            }
            setOpen(true)
            prepareLevel(sessionId)
          },
          onKeyDown(event) {
            if (event.key !== 'ArrowDown') return
            event.preventDefault()
            if (open) {
              menu.current?.querySelector('[role=\"menuitem\"]:not([aria-disabled=\"true\"])')?.focus?.()
              return
            }
            setOpen(true)
            prepareLevel(sessionId)
          },
        },
        h('span', { className: 'dsh-plus-subagents-activity', 'aria-hidden': 'true' },
          shellIcon('IconUsersOutlineRegular', 15, UsersGlyph()),
          running > 0 ? h('span', { className: 'dsh-plus-subagents-pulse' }) : null,
        ),
        h('span', { className: 'dsh-plus-subagents-count' }, String(entries.length)),
        ),
        panel,
      )
    }

    /**
     * One pane's tab strip, the way an editor group has one.
     *
     * Every Session this pane holds is a tab. The active one takes the product's
     * own active-tab treatment — business-blue label over a bar — plus a fill,
     * while the rest stay in the tertiary label. The row closes itself with its own
     * hairline, which the active bar sits on top of. Between
     * two idle tabs a hairline in the seam keeps neighbouring titles apart: these
     * are several Conversations in one row rather than one decorated title.
     *
     * A strip of its own instead of the shipped title bar: `conversation.header`
     * belongs to `main.conversation` and a slot name belongs to one entry, so this
     * pane draws its own chrome either way; the compact form is what a split can
     * afford, and the product's View roster and overflow menu ride along on the
     * right, where an editor group keeps its actions.
     *
     * A Session with a parent keeps its ancestry as the tab's tooltip, which the
     * old breadcrumb spelled out.
     */
    function PaneHeader({ group, tab, seat, views, view, corner }) {
      // The last pane's last tab is the only thing on screen: closing it would
      // blank the surface, so the interface leaves that close control off.
      const closable = !(countGroups(tree) === 1 && group.tabs.length === 1)
      const menu = tab !== null && typeof seat.renderFactorySlot === 'function'
        ? seat.renderFactorySlot('contextMenu.button', {
          target: { kind: 'sessionHeader', value: { sessionId: tab.sessionId } },
          label: text('paneMenu'),
          size: 'sm',
        })
        : null
      return h('div', {
        ...{ [ATTR_STRIP]: group.id },
        className: 'dsh-plus-pane-tabs',
      },
      h('div', { className: 'dsh-plus-pane-tab-scroll' }, ...group.tabs.map(candidate => h('div', {
        key: candidate.id,
        ...{ [ATTR_TAB]: candidate.sessionId, 'data-dsh-plus-tab-id': candidate.id, [ATTR_GROUP]: group.id },
        className: 'dsh-plus-pane-tab',
        ...(candidate.id === group.active ? { 'data-active': '' } : {}),
        'data-window-drag-exclude': '',
        title: ancestryOf(candidate.sessionId).map(id => titleOf(id)).join(' / '),
        draggable: true,
        onClick() {
          if (group.active === candidate.id && activeGroupId === group.id) return
          group.active = candidate.id
          activeGroupId = group.id
          afterChange()
        },
      },
      h('span', { className: 'dsh-plus-pane-tab-label' }, candidate.title),
      closable
        ? h('button', {
          type: 'button',
          className: 'dsh-plus-pane-tab-close',
          title: text('paneClose'),
          'aria-label': text('paneClose'),
          onClick(event) {
            event.stopPropagation()
            dropTab(candidate.id)
            afterChange()
          },
        }, '\u00d7')
        : null,
      ))),
      h('div', { className: 'dsh-plus-pane-actions' },
        h(PaneUtilities, { sessionId: tab === null ? undefined : tab.sessionId, seat }),
        ...paneActionNodes(group, views, view),
        h(PreviewToggle),
        menu,
        corner ? h(SidebarOpener) : null,
      ),
      )
    }

    /** One tab body: bind this session, then let the child slot draw the Conversation. */
    function TabBody({ sessionId, seat }) {
      const reference = acquire(sessionId)
      React.useEffect(() => {
        report({
          phase: 'split-body',
          sessionId,
          reference: reference !== undefined,
          provider: seat.provider !== null,
          renderSlot: typeof seat.renderSlot === 'function',
        })
      }, [])
      if (seat.provider === null || typeof seat.renderSlot !== 'function' || reference === undefined) return null
      return h(seat.provider, { session: reference }, seat.renderSlot(BODY_SLOT, {}))
    }

    /** Keeps one broken pane from taking the workspace down, and reports why. */
    class SplitBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      static getDerivedStateFromError() { return { failed: true } }

      componentDidCatch(error) {
        report({ phase: 'split-render-error', error: String(error?.message ?? error).slice(0, 400) })
      }

      render() {
        if (this.state.failed) return h('div', { style: { flex: 1, minHeight: 0 } })
        return this.props.children
      }
    }

    /**
     * The occurrence's phase, derived the way the product's other embedded host
     * derives it: a constant `active` would hand a brand-new Session a docked
     * composer where its blank home belongs.
     * @param props - the body slot's standard Session seats.
     * @returns 'settling' | 'hero' | 'active'.
     */
    function useEmbeddedPhase(props) {
      const useSession = props.useSession
      const useConversation = props.useConversation
      const session = typeof useSession === 'function' ? useSession(value => value) : undefined
      const conversation = typeof useConversation === 'function' ? useConversation(value => value) : undefined
      if (session === undefined || conversation === undefined) return 'active'
      const active = conversation.activeTargets.size > 0
        || (!session.blank && !session.awaitingFirstTurn)
        || session.running
      if (active || session.promptAttempted) return 'active'
      if (session.openState === 'loading') return 'settling'
      return session.openState === 'open' ? 'hero' : 'active'
    }

    /** Occupant of the session-scoped body slot: the shipped Conversation, embedded. */
    function SplitBody(props) {
      const factory = props.renderFactorySlot
      const phase = useEmbeddedPhase(props)
      if (typeof factory !== 'function') return null
      return factory('conversation.content', { variant: 'embedded', phase, hero: phase === 'hero' }, {
        slots: { views: EmbeddedChat },
      })
    }

    /**
     * The handle on the side column's left edge: an 8px hit strip over a
     * hairline, the same gesture the frame's column handle and the preview
     * column use. The element is written directly while dragging — a re-render
     * per pointer move would redraw every pane — and the width is committed
     * once on release.
     */
    function SideResize() {
      const [dragging, setDragging] = React.useState(false)
      const drag = React.useRef(null)
      const finish = () => {
        if (drag.current !== null && typeof drag.current.next === 'number') setSideWidth(drag.current.next)
        drag.current = null
        setDragging(false)
      }
      return h('div', {
        className: 'dsh-plus-side-resize',
        role: 'separator',
        'aria-orientation': 'vertical',
        title: text('sideResize'),
        'aria-label': text('sideResize'),
        'data-dragging': dragging ? 'true' : 'false',
        tabIndex: 0,
        onPointerDown(event) {
          const column = event.currentTarget.parentElement
          if (column === null) return
          drag.current = { x: event.clientX, width: column.getBoundingClientRect().width, next: undefined }
          try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* synthetic pointer */ }
          setDragging(true)
        },
        onPointerMove(event) {
          if (drag.current === null) return
          const column = event.currentTarget.parentElement
          if (column === null) return
          const host = column.parentElement
          // The drag stops at the workspace edge rather than at a chosen number: the
          // column is pinned inside that box, so anything past it would hang over
          // the frame with the Conversation underneath.
          const next = clampSideWidth(drag.current.width - (event.clientX - drag.current.x), host === null ? undefined : host.clientWidth)
          drag.current.next = next
          column.style.width = next + 'px'
          // The host is what the preview column and the scroll padding read, so
          // publishing the same width there keeps the band in step while the
          // pointer is still down.
          column.parentElement?.style.setProperty('--dsh-plus-side-width', next + 'px')
        },
        onPointerUp: finish,
        onPointerCancel: finish,
        onDoubleClick() {
          setSideWidth(SIDE_DEFAULT_WIDTH)
          notify()
        },
        onKeyDown(event) {
          const step = event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0
          if (step === 0) return
          event.preventDefault()
          setSideWidth(sideWidth() + step)
          notify()
        },
      })
    }

    /**
     * The pane's side column: the one View open beside the Conversation.
     *
     * The column carries no chrome of its own: head, title and second tab row all
     * stay with the pane, whose own View entries are the switch, and the entry that
     * reads as selected there is the View on screen. A row of chips inside the
     * column would give the same two choices a second, competing strip.
     */
    function SideColumn({ view, renderSlot }) {
      // Reported once per View: the Host exposes these from /dsh-desktop-plus/info,
      // which tells "rendered and empty" apart from "never mounted".
      React.useEffect(() => { report({ phase: 'split-side-column', component: view }) }, [view])
      return h('div', {
        className: 'dsh-plus-side',
        'data-dsh-plus-side': view,
        style: { width: sideWidth() + 'px', maxWidth: '100%' },
      },
      h(SideResize),
      h('div', { className: 'dsh-plus-side-body' }, renderSlot('conversation.session', { view })),
      )
    }

    /**
     * The occurrence's Views seat: the Conversation's own View, plus the side
     * column while it is open — drawn to the RIGHT of the preview column.
     *
     * Both the body and the column are occurrences of the same
     * `renderSlot` binding, which is how a second View gets drawn for a Session,
     * since that slot belongs to the `conversation.content` factory and a name
     * belongs to one owner.
     *
     * The column itself is a portal into the Session's `[data-conversation-content]`
     * — the box the preview column already positions itself in — because this seat
     * renders *inside* that box's scrollport, where an in-flow column would land
     * underneath the preview rather than beside it. Living there, the column pins
     * itself to the content's right edge and publishes its width as
     * `--dsh-plus-side-width`; the preview reads the same variable to step aside
     * and the scroll body reads it to reserve the band, so all three keep their
     * own width.
     */
    function SideSeat({ view, renderSlot }) {
      const anchor = React.useRef(null)
      const [host, setHost] = React.useState(null)
      React.useLayoutEffect(() => {
        const node = anchor.current === null ? null : anchor.current.closest('[data-conversation-content]')
        setHost(node ?? null)
      }, [])
      const width = sideWidth()
      React.useLayoutEffect(() => {
        if (host === null) return undefined
        host.setAttribute('data-dsh-plus-side-open', '')
        host.style.setProperty('--dsh-plus-side-width', width + 'px')
        return () => {
          host.removeAttribute('data-dsh-plus-side-open')
          host.style.removeProperty('--dsh-plus-side-width')
        }
      }, [host, width])
      /**
       * The composer band the column's two Views reserve, cleared.
       *
       * The trajectory ledger (--dsh-trajectory-bottom-clearance) and the stats table
       * (its own padding-bottom) both end --dsh-composer-height short of
       * their floor, because in the product they are full-width views sitting UNDER the
       * floating composer. This column is not: the composer stays in the space the
       * column's own padding reserves for it, to the LEFT of the column, so what those
       * Views reserve here is a strip of nothing along the panel's floor — the band a
       * reader asks about. Zeroing the measurement on this box collapses it to the
       * Views' own few pixels of margin. The product's subtree keeps its own copy on the
       * scroll body (a child of this box), so nothing else changes.
       */
      React.useLayoutEffect(() => {
        if (host === null) return undefined
        host.style.setProperty('--dsh-composer-height', '0px')
        return () => { host.style.removeProperty('--dsh-composer-height') }
      }, [host])
      const dom = runtime === null ? null : (typeof runtime.reactDOM === 'function' ? runtime.reactDOM() : null)
      const marker = h('span', { ref: anchor, style: { display: 'none' }, 'aria-hidden': 'true' })
      if (host === null || dom === null) return marker
      return h(React.Fragment, null, marker, dom.createPortal(h(SideColumn, { view, renderSlot }), host))
    }

    function EmbeddedChat(props) {
      const view = React.useContext(ViewChoice)
      const chosen = sideView()
      const sideId = chosen !== null && viewLabel(chosen) !== null ? chosen : null
      // A blank Session has neither trace nor cost table yet; reading it here keeps
      // the column closed until the first Turn.
      const blank = typeof props.useSession === 'function'
        ? props.useSession(snapshot => snapshot.blank === true)
        : false
      const body = props.renderSlot('conversation.session', { view })
      if (sideId === null || blank) return body
      // The seat renders beside the body, in the box the Conversation already
      // draws; it adds a hidden marker and nothing to the layout.
      return h(React.Fragment, null, body, h(SideSeat, { view: sideId, renderSlot: props.renderSlot }))
    }

    function GroupView({ group, seat, corner }) {
      const tab = activeTabOf(group)
      const views = conversationViews()
      const view = currentView(group, views)
      return h('div', {
        ...{ [ATTR_GROUP]: group.id },
        onPointerDown() { if (activeGroupId !== group.id) { activeGroupId = group.id; notify() } },
        style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 },
      },
      h(PaneHeader, { group, tab, seat, views, view, corner }),
      h(ViewChoice.Provider, { value: view },
        // The Conversation's own box, which is also the entry's: the subagent band
        // floats over its top-left corner, so the chat keeps every pixel of height
        // and nothing shifts when a Session has no catalog to show. The shipped
        // header keeps this entry at the leading edge of its own band; a pane would
        // otherwise lose it with that header (see `SubagentEntry`).
        h('div', { style: { position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
          h(SubagentEntry, {
            sessionId: tab === null ? undefined : tab.sessionId,
            useSessions: seat.useSessions,
            useSessionStatus: seat.useSessionStatus,
          }),
          tab === null ? null : h(TabBody, { key: tab.id, sessionId: tab.sessionId, seat }),
        ),
      ),
      )
    }

    function renderNode(node, seat, corner) {
      if (node === null || node === undefined) return null
      if (node.type === 'group') return h(GroupView, { key: node.id, group: node, seat, corner: node.id === corner })
      const horizontal = node.dir === 'row'
      return h('div', {
        key: node.id,
        style: { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, flexDirection: horizontal ? 'row' : 'column' },
      },
      h('div', { style: { display: 'flex', flex: node.ratio + ' 1 0', minWidth: 0, minHeight: 0 } }, renderNode(node.a, seat, corner)),
      h(Splitter, { key: 'sp-' + node.id, node }),
      h('div', { style: { display: 'flex', flex: (1 - node.ratio) + ' 1 0', minWidth: 0, minHeight: 0 } }, renderNode(node.b, seat, corner)),
      )
    }

    function SplitWorkspace(props) {
      useTicker()
      const root = React.useRef(null)
      // Expanding or collapsing the right panel resizes this column, and no other
      // report carries it: the observer tells the sidebar opener that its own
      // reason to exist is gone. It fires at most once per frame, and this render
      // leaves what it watches at the same size, so it feeds itself nothing.
      React.useEffect(() => {
        const node = root.current
        if (node === null || node === undefined || typeof ResizeObserver === 'undefined') return undefined
        const observer = new ResizeObserver(() => { notify() })
        observer.observe(node)
        return () => { observer.disconnect() }
      }, [])
      React.useEffect(() => {
        // The preview column's button lives in this header but its state lives
        // in the entry: collapse it from here and every pane redraws the glyph.
        const store = runtime === null ? null : runtime.previewCollapsed
        if (store === null || store === undefined || typeof store.subscribe !== 'function') return undefined
        return store.subscribe(() => { notify() })
      }, [])
      React.useEffect(() => {
        workspaceMounted = true
        workspaceNode = root.current
        report({
          phase: 'split-panel-mounted',
          provider: typeof props.SessionProvider === 'function',
          renderSlot: typeof props.renderSlot === 'function',
          factory: typeof props.renderFactorySlot === 'function',
        })
        return () => { workspaceMounted = false; workspaceNode = null }
      }, [])
      const seat = {
        provider: typeof props.SessionProvider === 'function' ? props.SessionProvider : null,
        renderSlot: props.renderSlot,
        renderFactorySlot: props.renderFactorySlot,
        // Root-scope framework props, carried down to the pane chrome: the
        // subagent entry reads the Session roster, the shared projections and the
        // unified UI status through these two hooks, and the pane header has no
        // seat of its own to take them from.
        useSessions: props.useSessions,
        useSessionStatus: props.useSessionStatus,
      }
      return h('div', {
        ref: root,
        'data-dsh-desktop-plus': 'split-workspace',
        style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', position: 'relative' },
      },
      tree === null
        ? h(SplitBoundary, null,
          h(BlankHome, { seat }),
          // With no pane there is no title bar to carry the opener; the blank home is
          // the one state it floats in, so the panel keeps an entry point there too.
          h('div', { className: 'dsh-plus-sidebar-float' }, h(SidebarOpener)))
        : h(SplitBoundary, null, renderNode(tree, seat, cornerGroupId(tree))),
      )
    }

    /**
     * The shipped blank home, for the one state a pane leaves out: no Session.
     *
     * `ConversationMainPanel` renders the same factory with `phase: 'hero'` on a
     * blank Session, and the factory accepts a missing Session, so an occurrence
     * without a binding draws exactly the "workspace picker + first prompt" screen
     * the product puts here. This workspace owns the conversation key, so that
     * screen comes from us too.
     */
    function BlankHome({ seat }) {
      if (typeof seat.renderFactorySlot !== 'function') return null
      return h('div', { style: { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, flexDirection: 'column' } },
        seat.renderFactorySlot('conversation.content', { variant: 'main', phase: 'hero', hero: true }, {}),
      )
    }

    /* ---------- mount ---------- */

    /**
     * Register the workspace panel, its drop preview, and the drag and click layer.
     * @param {object} pluginContext - client plugin context.
     * @param {object} shared - the entry's shared runtime.
     * @returns {{dispose: Function}} mount handle.
     */
    function mount(pluginContext, shared) {
      runtime = shared
      ctx = context() ?? pluginContext
      provider = null
      layoutService = ctx.get('layout') ?? null
      try {
        report({
          phase: 'split-mounted',
          sessions: ctx.get('sessions') !== undefined,
          layout: ctx.get('layout') !== undefined,
          provider: provider !== null,
          mainKey: MAIN_KEY,
          hasContent: document.querySelector('[data-conversation-content]') !== null,
          hasFlow: document.querySelector('[data-chat-flow]') !== null,
          hasScroll: document.querySelector('[data-conversation-scroll]') !== null,
          hasRow: document.querySelector('[data-row-key^="session:"]') !== null,
          hasSlots: ctx.slots !== undefined,
        })
      } catch (error) {
        report({ phase: 'split-mount-report-failed', error: String(error?.message ?? error) })
      }
      load()
      const disposers = []
      // The pane chrome's static stylesheet; the dynamic one in the entry keeps
      // the retraction hide rules, and this one dies with the plugin.
      try {
        disposers.push(ctx.effect(() => installPaneCss(), 'dsh-desktop-plus: split pane chrome'))
        report({ phase: 'split-chrome-installed' })
      } catch (error) {
        report({ phase: 'split-chrome-failed', error: String(error?.message ?? error) })
      }
      try {
        const subscription = layoutService?.panelInfo?.subscribe?.(() => notify())
        disposers.push(() => {
          try { if (typeof subscription === 'function') subscription(); else subscription?.unsubscribe?.() } catch { /* gone */ }
        })
        report({ phase: 'split-layout-bound' })
      } catch (error) {
        report({ phase: 'split-layout-failed', error: String(error?.message ?? error) })
      }
      try {
        const dispose = ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: MAIN_KEY,
          priority: MAIN_PRIORITY,
          children: {
            [BODY_SLOT]: { kind: 'single', scope: 'session' },
            [PANE_UTILITY_SLOT]: { kind: 'list', scope: 'session' },
          },
        }, SplitWorkspace))
        if (typeof dispose === 'function') disposers.push(dispose)
        report({ phase: 'split-slot-mounted', slot: 'main', key: MAIN_KEY, priority: MAIN_PRIORITY })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'main', error: String(error?.message ?? error) })
      }
      try {
        const dispose = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-desktop-plus-split-preview', order: 990,
        }, PreviewLayer))
        if (typeof dispose === 'function') disposers.push(dispose)
        report({ phase: 'split-slot-mounted', slot: 'shell.overlay' })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'shell.overlay', error: String(error?.message ?? error) })
      }
      try {
        const disposeBody = ctx.slots.inject(BODY_SLOT, () => ctx.slots.register({ name: BODY_SLOT }, SplitBody))
        if (typeof disposeBody === 'function') disposers.push(disposeBody)
        report({ phase: 'split-slot-mounted', slot: BODY_SLOT })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'shell.overlay', error: String(error?.message ?? error) })
      }
      try {
        ctx.effect(() => {
          document.addEventListener('dragstart', onDragStart, true)
          document.addEventListener('dragover', onDragOver, true)
          document.addEventListener('drop', onDrop, true)
          document.addEventListener('dragend', onDragEnd, true)
          return () => {
            document.removeEventListener('dragstart', onDragStart, true)
            document.removeEventListener('dragover', onDragOver, true)
            document.removeEventListener('drop', onDrop, true)
            document.removeEventListener('dragend', onDragEnd, true)
          }
        }, 'dsh-desktop-plus: split drag layer')
        report({ phase: 'split-drag-installed' })
      } catch (error) {
        report({ phase: 'split-drag-failed', error: String(error?.message ?? error) })
      }
      // Last, so every seat the sync path needs (the entry, the layout proxy,
      // the roster, Workspace navigation) is already wired when it starts.
      try {
        disposers.push(watchProduct())
        report({ phase: 'split-product-watching' })
      } catch (error) {
        report({ phase: 'split-product-failed', error: String(error?.message ?? error) })
      }
      return {
        dispose() {
          for (const dispose of disposers) { try { dispose() } catch { /* already gone */ } }
          releaseAll()
        },
      }
    }

    return { mount }
  },
})
