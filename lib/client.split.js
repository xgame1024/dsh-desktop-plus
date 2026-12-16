/**
 * Web client chunk: split workspace.
 *
 * The product keeps owning the Conversation surface: its native `main.conversation`
 * entry renders the real header (title, preset badge, View tabs, actions, menu,
 * corner buttons) and the real `conversation.content` factory renders the body.
 * This chunk adds an additive `conversation.hero.frame` HOC layer instead of
 * shadowing the main slot:
 *
 * - With one pane (the default) the layer renders its `children` untouched, so
 *   the single-Session screen is pixel-for-pixel the product's own.
 * - With more than one pane the layer returns `null` (hiding the native scroll
 *   body) and a root-scoped host in `shell.overlay` portals a split tree of
 *   panes into a persistent node it keeps attached to the main panel. Each pane
 *   renders the product's own `conversation.content` factory for its Session
 *   (native transcript, native View switching, native composer) plus its own
 *   preview seat. The host lives outside the product factory's React ancestry,
 *   so those pane occurrences are not recursive renders of `conversation.content`.
 * - Switching focus calls the product's `openSession`, which remounts the
 *   native `main.conversation` (header and outer content box) because its slot
 *   entry is keyed per Session. The pane host therefore never portals into that
 *   content box: changing a portal's container remounts the portal's whole
 *   subtree, which is what made every pane refresh on focus. The host keeps its
 *   own stable DOM node (appended to the main panel, fixed over the content box
 *   rect), so the panes stay mounted and keep their scroll and input state.
 * - Focusing a pane asks the product to open that Session, so the single native
 *   header above the panes switches to the focused pane's title, View tabs,
 *   preset badge and actions. The focused pane's close control rides that
 *   header's right-hand utilities row.
 *
 * Loaded by `lib/client.js` through `require.async('./client.split.js')`.
 * Layout persists in localStorage under `dsh-desktop-plus.split.v3`; a group
 * node is `{ type: 'group', id, sessionId }`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.split.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    /** The product's own UI primitives, when this shell exposes them. */
    let primitives = null
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch { primitives = null }

    let runtime = null
    const report = payload => runtime.reportClient(payload)
    const context = () => runtime.getContext()
    const text = (key, values) => runtime.text(key, values)

    /** Session-scoped child slot declared by the split HOC entry: one pane's Conversation. */
    const BODY_SLOT = 'plus.split.body'
    /**
     * Session-scoped child slot declared by the split HOC entry: a pane's own
     * utility seat, bound to the pane's Session. The conversation preview
     * registers here as well, so every pane carries its own preview column.
     */
    const PANE_UTILITY_SLOT = 'plus.split.pane.utility'
    /** The additive HOC slot owned by the product's `conversation.content` factory. */
    const HERO_FRAME_SLOT = 'conversation.hero.frame'
    const LAYOUT_EVENT = 'dsh-desktop-plus:layout'
    const STORE_KEY = 'dsh-desktop-plus.split.v3'
    const MAX_GROUPS = 4
    const EDGE = 0.25
    const SOURCE = 'splitWorkspace'
    const ATTR_GROUP = 'data-dsh-plus-group'
    const ATTR_SPLIT = 'data-dsh-plus-split'
    /** Root marker: more than one pane is on screen, kept in sync with every layout change. */
    const ATTR_SPLIT_ACTIVE = 'data-dsh-plus-split-active'
    /** Pane marker: the focused pane, styled with the product's accent ring. */
    const ATTR_PANE_ACTIVE = 'data-dsh-plus-pane-active'
    /** Root marker: a session-row drag is in flight through the split workspace. */
    const ATTR_SPLIT_DRAG = 'data-dsh-plus-split-dragging'
    const ROW_PREFIX = 'session:'

    let ctx = null
    /** `ctx.get('layout')`: the cordis proxy answers `ctx.layout` only after a declared inject. */
    let layoutService = null
    let tree = null
    /** Persisted layout, kept raw until the Session roster can validate its Sessions. */
    let stored = null
    let activeGroupId = null
    let seq = 0
    let dragSession = null
    let dropTarget = null
    let nullReported = false
    /** Last observed native New Session home state, for transition notifications. */
    let nativeHome = null
    const refs = new Map()
    const listeners = new Set()

    /** Marks the React subtree of a pane body, so its inner HOC occurrence renders its own children. */
    const PaneGuard = React.createContext(false)

    /**
     * Publish the workspace's two root markers synchronously: the preview anchor
     * (in the native header seat) and the drag styles read the DOM marker rather
     * than a node that may not be attached yet.
     */
    function syncRootMarkers() {
      if (typeof document === 'undefined') return
      const root = document.documentElement
      if (root === null) return
      try {
        if (isSplitActive()) root.setAttribute(ATTR_SPLIT_ACTIVE, '')
        else root.removeAttribute(ATTR_SPLIT_ACTIVE)
        if (dragSession !== null) root.setAttribute(ATTR_SPLIT_DRAG, '')
        else root.removeAttribute(ATTR_SPLIT_DRAG)
      } catch { /* no document */ }
    }

    /** Custom event so the preview anchor can re-resolve its host when panes change. */
    function notify() {
      syncRootMarkers()
      nativeHome = isNewSessionHome()
      for (const listener of listeners) { try { listener() } catch { /* keep the others */ } }
      try { window.dispatchEvent(new Event(LAYOUT_EVENT)) } catch { /* no window */ }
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

    /* ---------- tree ---------- */

    function mkGroup(sessionId) { return { type: 'group', id: nextId('g'), sessionId: sessionId ?? null } }

    function eachGroup(node, fn) {
      if (node === null || node === undefined) return
      if (node.type === 'group') { fn(node); return }
      eachGroup(node.a, fn)
      eachGroup(node.b, fn)
    }

    function withGroups(node) { const out = []; eachGroup(node, group => out.push(group)); return out }
    function findGroup(node, gid) { return withGroups(node).find(group => group.id === gid) ?? null }
    function countGroups(node) { return withGroups(node).length }
    function firstGroup(node) { return withGroups(node)[0] ?? null }

    /** Whether the workspace is showing more than one pane (anything else is the native single screen). */
    function isSplitActive() { return tree !== null && countGroups(tree) > 1 }

    /** Every pane that currently holds this Session, in tree order. */
    function groupsHolding(node, sessionId) {
      return withGroups(node).filter(group => group.sessionId === sessionId)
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

    /**
     * Keep a Session in one pane only: drop every pane except `keep` that shows it.
     * @param {string} sessionId - the Session to de-duplicate.
     * @param {string|null} keep - the one pane allowed to keep it, or null to keep none.
     */
    function evictSession(sessionId, keep) {
      for (const group of groupsHolding(tree, sessionId)) {
        if (group.id === keep) continue
        tree = removeGroupNode(tree, group.id)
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
     * keeps each of them and later copies are dropped.
     */
    function sanitize(node, seen) {
      if (node === null || node === undefined || typeof node !== 'object') return null
      if (node.type === 'group') {
        const sessionId = node.sessionId
        if (typeof sessionId !== 'string' || sessionId === '' || !known(sessionId) || seen.has(sessionId)) return null
        seen.add(sessionId)
        return { type: 'group', id: String(node.id ?? nextId('g')), sessionId }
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
     * `sanitize` drops panes whose Session the roster leaves unlisted, so the tree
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
        // `conversation` is the facet that keeps the Session's Conversation
        // assembly (history nodes, Chat snapshot) attached to this reference.
        // Without it a non-current pane still shows the composer chrome but the
        // Chat view has no nodes to render.
        const reference = service.retain(sessionId, { source: SOURCE, facets: { conversation: true } })
        refs.set(sessionId, reference)
        return reference
      } catch (error) {
        report({ phase: 'split-retain-failed', sessionId, error: String(error?.message ?? error) })
        return undefined
      }
    }

    function releaseUnused() {
      const used = new Set()
      for (const group of withGroups(tree)) used.add(group.sessionId)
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
      return group === null ? undefined : group.sessionId ?? undefined
    }

    /**
     * Ask the product to navigate to a Session.
     *
     * The shell owns which Session is current — the native header, window title,
     * right sidebar and composer drafts all follow `ctx.uiWorkspace.openSession` —
     * so focusing a pane navigates the product and the header switches with it.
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

    /** Close one pane; the last pane stays on screen as the native single screen. */
    function closeGroup(gid) {
      if (countGroups(tree) < 2 || findGroup(tree, gid) === null) return false
      tree = removeGroupNode(tree, gid)
      if (activeGroupId === gid) {
        const next = firstGroup(tree)
        activeGroupId = next === null ? null : next.id
      }
      afterChange()
      return true
    }

    /**
     * Open a Session in one pane, replacing what that pane held.
     *
     * A Session lives in one pane only: one already on screen in another pane
     * gets focus there instead, so this never creates a second copy.
     */
    function openInGroup(gid, sessionId) {
      const target = findGroup(tree, gid)
      if (target === null) return false
      const owner = withGroups(tree).find(group => group.sessionId === sessionId) ?? null
      if (owner !== null) {
        activeGroupId = owner.id
        afterChange()
        return true
      }
      target.sessionId = sessionId
      activeGroupId = target.id
      acquire(sessionId)
      afterChange()
      return true
    }

    function splitWith(gid, dir, side, sessionId) {
      const target = findGroup(tree, gid)
      if (target === null) return false
      if (target.sessionId === sessionId) {
        activeGroupId = target.id
        afterChange()
        return false
      }
      evictSession(sessionId, null)
      if (findGroup(tree, gid) === null) { afterChange(); return false }
      const fresh = mkGroup(sessionId)
      tree = splitGroupNode(tree, gid, dir, side, fresh) ?? fresh
      activeGroupId = fresh.id
      acquire(sessionId)
      afterChange()
      return true
    }

    /**
     * Split the native single screen: the current Session stays in its pane and
     * the dragged one opens beside it.
     */
    function splitFromSingle(dir, side, sessionId) {
      const current = currentSessionId() ?? focusedSession()
      if (typeof current !== 'string' || current === '') { navigate(sessionId); return false }
      if (current === sessionId) return false
      if (tree === null || firstGroup(tree) === null) {
        tree = mkGroup(current)
        const group = firstGroup(tree)
        activeGroupId = group === null ? null : group.id
        acquire(current)
      }
      const focused = findGroup(tree, activeGroupId) ?? firstGroup(tree)
      if (focused === null) { navigate(sessionId); return false }
      if (focused.sessionId !== current) {
        focused.sessionId = current
        acquire(current)
      }
      return splitWith(focused.id, dir, side, sessionId)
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
     * @returns the current Session id, or undefined before one is selected.
     */
    function currentSessionId() {
      try {
        const binding = ctx.get('uiSession')?.adapter?.current?.getSnapshot?.()
        const key = binding?.key
        if (typeof key === 'string' && key !== '') return key
      } catch { /* fall through to the roster */ }
      try {
        const rows = sessions()?.list?.getSnapshot?.()?.byId ?? {}
        for (const id of Object.keys(rows)) {
          if ((rows[id]?.retainedBy?.mainView ?? 0) > 0) return id
        }
      } catch { /* nothing to read */ }
      return undefined
    }

    /**
     * Whether the product is showing its native blank New Session home: no
     * current Session yet, or the current Session is still blank (before its
     * first accepted prompt). Split panes step aside so that home is full-screen.
     * @returns whether the native create-Session screen owns the content area.
     */
    function isNewSessionHome() {
      const sessionId = currentSessionId()
      if (sessionId === undefined) return true
      const row = rowOf(sessionId)
      return row !== undefined && row.blank === true
    }

    /** Re-render split surfaces when the product enters or leaves the native New Session home. */
    function syncNativeHome() {
      if (isNewSessionHome() !== nativeHome) notify()
    }

    /** Whether the Session roster has landed, which makes a stored layout safe to validate. */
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
     * Picking a row in the sidebar either focuses the pane that already holds
     * that Session or replaces the focused pane's Session. Conversely focusing a
     * pane calls `openSession`, which moves the product's current Session and
     * with it the native header.
     */
    function syncFromCurrent() {
      if (syncing) return
      const sessionId = currentSessionId()
      if (sessionId === undefined || !known(sessionId)) return
      const focused = findGroup(tree, activeGroupId) ?? firstGroup(tree)
      if (tree === null || focused === null) { enterWorkspace(sessionId); return }
      if (focused.sessionId === sessionId) return
      const owner = withGroups(tree).find(group => group.sessionId === sessionId) ?? null
      syncing = true
      try {
        if (owner !== null) {
          activeGroupId = owner.id
          save()
          notify()
          return
        }
        focused.sessionId = sessionId
        activeGroupId = focused.id
        acquire(sessionId)
        releaseUnused()
        save()
        notify()
      } finally { syncing = false }
    }

    /**
     * Build the layout the workspace must always have: the stored one, or one
     * pane on the Session the product shows.
     * @returns whether the workspace has a tree now.
     */
    function ensureTree() {
      if (tree !== null) return true
      if (stored !== null && rosterReady() && restore()) { notify(); return true }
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
     * Keep the workspace in step with the product: the roster, the restored
     * navigation, and every later navigation arrive after mount.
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
        // Entering or leaving the blank New Session home changes no pane, so
        // syncFromCurrent stays silent; the split surfaces still need a tick.
        syncNativeHome()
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

    /** Whether the centre column is showing the conversation rather than another global panel. */
    function panelActive() {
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

    function splitPlan(groupId, rect, zone) {
      return {
        mode: 'split', groupId,
        dir: zone === 'start-x' || zone === 'end-x' ? 'row' : 'col',
        side: zone === 'start-x' || zone === 'start-y' ? 'start' : 'end',
        rect: halfRect(rect, zone),
      }
    }

    function planAt(event) {
      if (typeof document === 'undefined') return null
      const x = event.clientX
      const y = event.clientY
      if (!panelActive()) return null
      if (isSplitActive() && currentSessionId() !== undefined) {
        for (const group of withGroups(tree)) {
          const rect = rectOf(document.querySelector('[' + ATTR_GROUP + '="' + group.id + '"]'))
          if (rect === null || !inRect(rect, x, y, 5)) continue
          let zone = zoneOf(rect, x, y)
          if (zone !== 'center' && countGroups(tree) >= MAX_GROUPS) zone = 'center'
          if (zone === 'center') return { mode: 'open', groupId: group.id, rect }
          return splitPlan(group.id, rect, zone)
        }
        return null
      }
      // Single native screen: the whole conversation content area is the target.
      const content = rectOf(document.querySelector('[data-conversation-content]'))
      if (content === null || !inRect(content, x, y, 0)) return null
      const current = currentSessionId()
      if (current === undefined) return { mode: 'enter', rect: content }
      const zone = zoneOf(content, x, y)
      if (zone === 'center') return { mode: 'open-native', rect: content }
      return { mode: 'split-single', dir: zone === 'start-x' || zone === 'end-x' ? 'row' : 'col', side: zone === 'start-x' || zone === 'start-y' ? 'start' : 'end', rect: halfRect(content, zone) }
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
      const row = target.closest('[data-row-key^="' + ROW_PREFIX + '"]')
      if (row === null) return
      let sessionId = ''
      try { sessionId = event.dataTransfer === null || event.dataTransfer === undefined ? '' : event.dataTransfer.getData('text/plain') } catch { sessionId = '' }
      if (sessionId === '') sessionId = String(row.getAttribute('data-row-key') ?? '').slice(ROW_PREFIX.length)
      if (sessionId === '') return
      dragSession = { sessionId }
      nullReported = false
      syncRootMarkers()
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
          report({ phase: 'split-plan-null', panelActive: panelActive() })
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
      if (plan.mode === 'enter' || plan.mode === 'open-native') {
        if (currentSessionId() !== drag.sessionId) navigate(drag.sessionId)
      } else if (plan.mode === 'open') {
        openInGroup(plan.groupId, drag.sessionId)
      } else if (plan.mode === 'split-single') {
        splitFromSingle(plan.dir, plan.side, drag.sessionId)
      } else {
        splitWith(plan.groupId, plan.dir, plan.side, drag.sessionId)
      }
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

    /* ---------- pane chrome: only the split layout and a close button ---------- */

    const PANE_CSS = `
/* Split mode marks the native content box so the outer width handles stay out
   of the way and an outer hero phase does not center active pane transcripts. */
[data-conversation-content]${'[' + ATTR_SPLIT + ']'} > [data-width-handle] { display: none !important; }
html [data-conversation-content]${'[' + ATTR_SPLIT + ']'} [data-conversation-scroll] {
  justify-content: flex-start !important; }

.dsh-plus-panes-host { position: fixed; display: flex; min-width: 0; min-height: 0;
  background: var(--dsw-alias-bg-base); z-index: 1; }
.dsh-plus-pane { position: relative; display: flex; flex-direction: column; flex: 1;
  min-width: 0; min-height: 0; overflow: hidden; }
/* The focused pane carries an inset accent ring over its content, matching the
   product's focus colour, so the active split is obvious at a glance. */
.dsh-plus-pane::after { content: ''; position: absolute; inset: 0; pointer-events: none;
  z-index: 20; opacity: 0; transition: opacity 120ms ease;
  box-shadow: inset 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.dsh-plus-pane${'[' + ATTR_PANE_ACTIVE + ']'}::after { opacity: 1; }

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

/* While a Session row is dragged through the split workspace the split layer owns
   the drop: hide the product's own drop zones (the collapsed right sidebar's
   "open in sidebar" card and the composer reference targets). Their blurred cards
   stack at z-index 72 and would cover the pane drop preview and the panes. */
html${'[' + ATTR_SPLIT_DRAG + ']'} [data-drop-zone] { display: none !important; }

/* Preview toggle and pane close in the native header utilities row. Both ARE the
   product's compact Button; the hand-written fallbacks keep the same metrics when
   the shell leaves the primitives out. */
.dsh-plus-preview-toggle, .dsh-plus-pane-close { flex: none; }
.dsh-plus-preview-toggle-fallback, .dsh-plus-pane-close-fallback { box-sizing: border-box;
  display: inline-flex; flex: none; align-items: center; justify-content: center;
  height: 28px; padding: 0 10px; border: none;
  border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-primary); cursor: pointer; }
.dsh-plus-preview-toggle-fallback:hover, .dsh-plus-pane-close-fallback:hover {
  background: var(--dsw-alias-interactive-bg-hover); }
.dsh-plus-preview-toggle-fallback:active, .dsh-plus-pane-close-fallback:active {
  background: var(--dsw-alias-interactive-bg-active); }
.dsh-plus-preview-toggle-fallback:focus-visible, .dsh-plus-pane-close-fallback:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: -2px; }
`

    /** Install the split stylesheet once; its disposer removes the element. */
    function installPaneCss() {
      const tag = document.createElement('style')
      tag.dataset.plugin = 'dsh-desktop-plus'
      tag.dataset.dshDesktopPlusPane = ''
      tag.textContent = PANE_CSS
      document.head.appendChild(tag)
      return () => { try { tag.remove() } catch { /* already gone */ } }
    }

    /**
     * The preview column's toggle, mounted into the native header's utilities
     * list slot so the single native header carries it for the focused Session.
     * @returns {React.ReactElement | null} the toggle, or null while the store is absent.
     */
    function PreviewToggle() {
      const store = runtime === null ? null : runtime.previewCollapsed
      const [, bump] = React.useState(0)
      React.useEffect(() => {
        if (store === null || store === undefined || typeof store.subscribe !== 'function') return undefined
        return store.subscribe(() => bump(value => value + 1))
      }, [store])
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
        'data-dsh-plus-preview-toggle': '',
        title: label,
        'aria-label': label,
        'aria-pressed': collapsed ? 'false' : 'true',
      }
      if (drawable(Button) && drawable(Icon)) {
        return h(Button, {
          ...shared,
          size: 'sm',
          icon: h(Icon),
          className: 'dsh-plus-preview-toggle',
          onClick() { store.toggle() },
        })
      }
      return h('button', {
        ...shared,
        type: 'button',
        className: 'dsh-plus-preview-toggle-fallback',
        onClick() { store.toggle() },
      }, h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 },
        h('path', { d: collapsed ? 'M9.5 4 6 8l3.5 4' : 'M6.5 4 10 8l-3.5 4' })))
    }

    /**
     * The focused pane's close control, mounted into the native header's
     * utilities list slot so it rides the right side of the title bar beside the
     * other header actions. It renders only while a split is open; the last pane
     * stays on screen as the native single screen and has no close control.
     * @returns {React.ReactElement | null} the close button, or null outside a split.
     */
    function PaneClose() {
      useTicker()
      if (!isSplitActive() || isNewSessionHome()) return null
      const group = findGroup(tree, activeGroupId) ?? firstGroup(tree)
      if (group === null || countGroups(tree) < 2) return null
      const label = text('paneClose')
      const Button = primitives === null ? null : primitives.Button
      const Icon = primitives === null ? null : primitives.IconCloseOutlineRegular
      const drawable = value => typeof value === 'function' || (typeof value === 'object' && value !== null)
      const shared = {
        'data-dsh-plus-pane-close': '',
        title: label,
        'aria-label': label,
      }
      if (drawable(Button) && drawable(Icon)) {
        return h(Button, {
          ...shared,
          size: 'sm',
          icon: h(Icon),
          className: 'dsh-plus-pane-close',
          onClick() { closeGroup(group.id) },
        })
      }
      return h('button', {
        ...shared,
        type: 'button',
        className: 'dsh-plus-pane-close-fallback',
        onClick() { closeGroup(group.id) },
      }, h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 },
        h('path', { d: 'M4 4l8 8M12 4l-8 8' })))
    }

    /* ---------- pane tree ---------- */

    /**
     * One pane: the product's own Conversation content for this Session, plus
     * its own preview anchor. The pane's body is wrapped in `PaneGuard`, so the
     * inner `conversation.hero.frame` HOC occurrence renders its native children
     * instead of splitting again.
     */
    function PaneView({ group, seat }) {
      const sessionId = group.sessionId
      const reference = typeof sessionId === 'string' && sessionId !== '' ? acquire(sessionId) : undefined
      const focused = (findGroup(tree, activeGroupId) ?? firstGroup(tree))?.id === group.id
      const activate = () => {
        if (activeGroupId === group.id) return
        activeGroupId = group.id
        afterChange()
      }
      return h('div', {
        ...{ [ATTR_GROUP]: group.id, [ATTR_PANE_ACTIVE]: focused ? '' : undefined },
        className: 'dsh-plus-pane',
        onPointerDownCapture: activate,
        onFocusCapture: activate,
      },
      reference === undefined || seat.provider === null || typeof seat.renderSlot !== 'function'
        ? null
        : h(PaneGuard.Provider, { value: true },
          h(seat.provider, { session: reference },
            seat.renderSlot(BODY_SLOT, {}),
            seat.renderSlot(PANE_UTILITY_SLOT, { paneId: group.id }))),
      )
    }

    function renderNode(node, seat) {
      if (node === null || node === undefined) return null
      if (node.type === 'group') return h(PaneView, { key: node.id, group: node, seat })
      const horizontal = node.dir === 'row'
      return h('div', {
        key: node.id,
        style: { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, flexDirection: horizontal ? 'row' : 'column' },
      },
      h('div', { style: { display: 'flex', flex: node.ratio + ' 1 0', minWidth: 0, minHeight: 0 } }, renderNode(node.a, seat)),
      h(Splitter, { key: 'sp-' + node.id, node }),
      h('div', { style: { display: 'flex', flex: (1 - node.ratio) + ' 1 0', minWidth: 0, minHeight: 0 } }, renderNode(node.b, seat)),
      )
    }

    /**
     * The additive `conversation.hero.frame` HOC layer.
     *
     * In split mode the outer occurrence hides the native scroll body (the
     * panes are hosted by `SplitHost` in a root-scoped overlay and portaled into
     * the content box); nested occurrences inside a pane see `PaneGuard` and
     * return their own native scroll body. With one pane it returns `children`
     * unchanged, so the single-Session screen stays the product's own.
     */
    function SplitSuppressLayer(props) {
      useTicker()
      const guard = React.useContext(PaneGuard)
      if (guard) return props.children ?? null
      if (isSplitActive() && !isNewSessionHome()) return null
      return props.children ?? null
    }

    /** Keeps one broken split layer from taking the natively rendered Conversation down. */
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
        if (this.state.failed) return this.props.fallback ?? null
        return this.props.children
      }
    }

    /** Registered occupant of `conversation.hero.frame`: the suppression layer inside an error boundary. */
    function SplitFrameEntry(props) {
      return h(SplitBoundary, { fallback: props.children }, h(SplitSuppressLayer, props))
    }

    /** The outer native content box, i.e. the one that does not live inside a pane subtree. */
    function nativeContentBox() {
      if (typeof document === 'undefined') return null
      for (const node of document.querySelectorAll('[data-conversation-content]')) {
        if (node.closest('[data-dsh-plus-panes]') === null) return node
      }
      return null
    }

    /**
     * The stable element the pane host attaches to.
     *
     * `main.conversation` is a session-scoped slot entry keyed per Session, so
     * the native content box is replaced on every focus switch. The `main` slot
     * outlet above it is not: its parent is the main panel column, which stays
     * mounted across Session switches. Appending the host there keeps the pane
     * DOM attached while the wrapper refits the host over the content box.
     * @param box - the current outer native content box.
     * @returns the element to hold the host, or the overlay layer as fallback.
     */
    function stableHostFor(box) {
      if (typeof document === 'undefined') return null
      const outlet = box === null ? null : box.closest('[data-slot="main"]')
      const panel = outlet === null ? null : outlet.parentElement
      if (panel !== null && panel !== undefined) return panel
      return document.querySelector('[data-shell-overlay]') ?? document.body
    }

    /**
     * Root-scoped host for the split panes.
     *
     * It lives in `shell.overlay` — outside the product's `conversation.content`
     * Factory ancestry — so each pane's own `conversation.content` occurrence is
     * not a recursive render of the factory. The host owns one persistent DOM
     * node: it is appended to the main panel and fixed over the outer native
     * content box below the untouched native header. Because the portal
     * container never changes, a focus switch that remounts the native main
     * panel does not remount the panes. While split is inactive it renders
     * nothing at all and detaches its node.
     */
    function SplitHost(props) {
      useTicker()
      const active = isSplitActive() && !isNewSessionHome()
      const hostRef = React.useRef(null)
      if (hostRef.current === null && typeof document !== 'undefined') {
        const node = document.createElement('div')
        node.className = 'dsh-plus-panes-host'
        node.setAttribute('data-dsh-plus-panes', '')
        hostRef.current = node
      }
      React.useLayoutEffect(() => {
        if (!active) return undefined
        const host = hostRef.current
        if (host === null) return undefined
        let cancelled = false
        let raf = 0
        let retry = 0
        let box = null
        let resizeObserver = null
        let syncing = false
        const detachBox = () => {
          if (box !== null) { try { box.removeAttribute(ATTR_SPLIT) } catch { /* already gone */ } box = null }
          if (resizeObserver !== null) {
            try { resizeObserver.disconnect() } catch { /* already gone */ }
            resizeObserver = null
          }
        }
        const sync = () => {
          if (cancelled || syncing) return
          syncing = true
          try {
            const next = nativeContentBox()
            if (next === null) {
              // A global panel replaced the conversation surface: keep the panes
              // mounted, just hide them until the content box returns.
              detachBox()
              host.style.visibility = 'hidden'
              return
            }
            if (next !== box) {
              detachBox()
              box = next
              box.setAttribute(ATTR_SPLIT, '')
              if (typeof ResizeObserver === 'function') {
                resizeObserver = new ResizeObserver(() => { schedule() })
                resizeObserver.observe(box)
              }
            }
            const container = stableHostFor(box)
            if (container !== null && host.parentElement !== container) container.appendChild(host)
            const rect = box.getBoundingClientRect()
            if (rect.width > 0 && rect.height > 0) {
              host.style.left = rect.left + 'px'
              host.style.top = rect.top + 'px'
              host.style.width = rect.width + 'px'
              host.style.height = rect.height + 'px'
            }
            host.style.visibility = ''
          } finally {
            syncing = false
          }
        }
        const schedule = () => {
          if (cancelled || raf !== 0) return
          raf = requestAnimationFrame(() => { raf = 0; sync() })
        }
        const scheduleBoth = () => {
          schedule()
          if (retry !== 0) window.clearTimeout(retry)
          retry = window.setTimeout(() => { retry = 0; schedule() }, 120)
        }
        // Synchronous first fit: the host node must already be attached when the
        // other layout effects/passive effects of this commit run, or the native
        // header's preview anchor would look up its host and settle on the hidden
        // outer content box before the panes exist.
        sync()
        let unsubscribe
        try {
          const source = ctx.get('uiSession')?.adapter?.current
          if (source !== undefined && typeof source.subscribe === 'function') unsubscribe = source.subscribe(scheduleBoth)
        } catch { /* the layout event still reports */ }
        window.addEventListener(LAYOUT_EVENT, scheduleBoth)
        window.addEventListener('resize', schedule)
        return () => {
          cancelled = true
          if (raf !== 0) cancelAnimationFrame(raf)
          if (retry !== 0) window.clearTimeout(retry)
          window.removeEventListener(LAYOUT_EVENT, scheduleBoth)
          window.removeEventListener('resize', schedule)
          try { if (typeof unsubscribe === 'function') unsubscribe() } catch { /* already gone */ }
          detachBox()
          try { if (host.parentElement !== null) host.parentElement.removeChild(host) } catch { /* already gone */ }
        }
      }, [active])
      if (!active) return null
      const dom = runtime === null ? null : (typeof runtime.reactDOM === 'function' ? runtime.reactDOM() : null)
      if (dom === null || hostRef.current === null) return null
      const seat = {
        provider: typeof props.SessionProvider === 'function' ? props.SessionProvider : null,
        renderSlot: props.renderSlot,
      }
      return dom.createPortal(renderNode(tree, seat), hostRef.current)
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

    /**
     * Occupant of the session-scoped body slot: the product's own Conversation
     * content factory, untouched — default native Views, native composer, native
     * transcript. No local `views` override, so View selection follows the
     * per-Session store the native header writes.
     */
    function SplitBody(props) {
      const factory = props.renderFactorySlot
      const phase = useEmbeddedPhase(props)
      if (typeof factory !== 'function') return null
      return factory('conversation.content', { variant: 'embedded', phase, hero: phase === 'hero' }, {})
    }

    /* ---------- mount ---------- */

    /**
     * Register the split HOC layer, its body occupant, the preview toggle, the
     * drop preview, and the drag layer.
     * @param {object} pluginContext - client plugin context.
     * @param {object} shared - the entry's shared runtime.
     * @returns {{dispose: Function}} mount handle.
     */
    function mount(pluginContext, shared) {
      runtime = shared
      ctx = context() ?? pluginContext
      layoutService = ctx.get('layout') ?? null
      try {
        report({
          phase: 'split-mounted',
          sessions: ctx.get('sessions') !== undefined,
          layout: ctx.get('layout') !== undefined,
          hasContent: document.querySelector('[data-conversation-content]') !== null,
          hasRow: document.querySelector('[data-row-key^="session:"]') !== null,
          hasSlots: ctx.slots !== undefined,
        })
      } catch (error) {
        report({ phase: 'split-mount-report-failed', error: String(error?.message ?? error) })
      }
      load()
      const disposers = []
      try {
        disposers.push(ctx.effect(() => installPaneCss(), 'dsh-desktop-plus: split pane styles'))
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
      // The additive HOC layer inside the product's content body: hides the
      // native scroll body while split is active, and passes it through in the
      // single-Session screen.
      try {
        const dispose = ctx.slots.inject(HERO_FRAME_SLOT, () => ctx.slots.register({
          name: HERO_FRAME_SLOT,
          id: 'dsh-desktop-plus-split',
        }, SplitFrameEntry))
        if (typeof dispose === 'function') disposers.push(dispose)
        report({ phase: 'split-slot-mounted', slot: HERO_FRAME_SLOT })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: HERO_FRAME_SLOT, error: String(error?.message ?? error) })
      }
      try {
        const disposeBody = ctx.slots.inject(BODY_SLOT, () => ctx.slots.register({ name: BODY_SLOT }, SplitBody))
        if (typeof disposeBody === 'function') disposers.push(disposeBody)
        report({ phase: 'split-slot-mounted', slot: BODY_SLOT })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: BODY_SLOT, error: String(error?.message ?? error) })
      }
      // Root-scoped host: renders each pane's conversation.content factory outside
      // the native factory's ancestry, and keeps one persistent DOM node appended
      // to the main panel over the content box. Declaring a session-scoped child
      // supplies SessionProvider + renderSlot.
      try {
        const disposeHost = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'dsh-desktop-plus-split-host',
          order: 989,
          children: {
            [BODY_SLOT]: { kind: 'single', scope: 'session' },
            [PANE_UTILITY_SLOT]: { kind: 'list', scope: 'session' },
          },
        }, SplitHost))
        if (typeof disposeHost === 'function') disposers.push(disposeHost)
        report({ phase: 'split-slot-mounted', slot: 'shell.overlay:host' })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'shell.overlay:host', error: String(error?.message ?? error) })
      }
      // The preview column's toggle rides the native header utilities row.
      try {
        const disposeToggle = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'dsh-desktop-plus-preview-toggle',
          order: 59,
        }, PreviewToggle))
        if (typeof disposeToggle === 'function') disposers.push(disposeToggle)
        report({ phase: 'split-slot-mounted', slot: 'conversation.session.header.utilities' })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'conversation.session.header.utilities', error: String(error?.message ?? error) })
      }
      // The focused pane's close control sits on the title bar's right side too.
      try {
        const disposePaneClose = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'dsh-desktop-plus-pane-close',
          order: 61,
        }, PaneClose))
        if (typeof disposePaneClose === 'function') disposers.push(disposePaneClose)
        report({ phase: 'split-slot-mounted', slot: 'conversation.session.header.utilities:pane-close' })
      } catch (error) {
        report({ phase: 'split-slot-failed', slot: 'conversation.session.header.utilities:pane-close', error: String(error?.message ?? error) })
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
      // Last, so every seat the sync path needs is already wired when it starts.
      try {
        disposers.push(watchProduct())
        report({ phase: 'split-product-watching' })
      } catch (error) {
        report({ phase: 'split-product-failed', error: String(error?.message ?? error) })
      }
      return {
        dispose() {
          for (const dispose of disposers) { try { dispose() } catch { /* already gone */ } }
          if (typeof document !== 'undefined') {
            document.documentElement.removeAttribute(ATTR_SPLIT_ACTIVE)
            document.documentElement.removeAttribute(ATTR_SPLIT_DRAG)
          }
          releaseAll()
        },
      }
    }

    return { mount }
  },
})
