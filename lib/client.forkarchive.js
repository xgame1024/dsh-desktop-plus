/**
 * Web client chunk: archive the source Session when it is forked.
 *
 * Loaded by \`lib/client.js\` through \`require.async('./client.forkarchive.js')\`.
 *
 * A fork leaves two conversations behind: the branch the user asked for and the
 * original, which they just finished with. Every browser-side fork goes through
 * one method — \`ctx.sessions.fork(opts)\` in \`dsh-api-session-controller\` — from
 * the sidebar menu, the keyboard shortcut and a message's branch button. So this
 * chunk wraps that single method and archives \`opts.sessionId\` once the child
 * exists, which covers every affordance at once.
 *
 * Archiving is the shipped one (\`uiWorkspace.archiveSession\`), so the archive
 * set, the sidebar filter and the "archived sessions cannot be opened" rule
 * behave exactly as a manual archive does.
 *
 * A source still running work (a turn, a job, a subagent, a reminder) gets a
 * refusal from the Host. Stopping that work deserves an explicit decision, so the
 * refusal opens the confirmation dialog below and the work carries on until the
 * user answers.
 *
 * The wrapper is transparent: it resolves with the same child id, rethrows the
 * same fork failure, and keeps an archive failure from failing the fork.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.forkarchive.js',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    let runtime = null
    const text = (key, values) => runtime.text(key, values)
    const reportClient = payload => runtime.reportClient(payload)

    /** Marks the wrapper this chunk installed on the Sessions service. */
    const WRAPPED = Symbol.for('dsh-desktop-plus.forkArchive')

    /** The plugin context, kept for the dialog's own archive call. */
    let pluginContext = null

    /** The product's `Modal` and `Button`, assigned in `mount` from the entry's runtime. */
    let Modal = null
    let Button = null
    /** Set once a missing primitive has been reported, so the diagnostics stay quiet after it. */
    let primitivesReported = false

    /**
     * @param {string} dialog - which dialog found no primitives.
     * @returns {void}
     */
    function reportNoPrimitives(dialog) {
      if (primitivesReported) return
      primitivesReported = true
      reportClient({ phase: 'fork-archive', component: 'no-primitives', error: dialog })
    }

    /**
     * One refusal waiting for the user's answer: the Session that could not be
     * archived and the activity the Host reported for it. It renders nothing
     * while empty, so idle cost is one subscriber.
     */
    const pendingDialog = (() => {
      let pending = null
      const listeners = new Set()
      return {
        get: () => pending,
        set(next) {
          pending = next
          for (const listener of [...listeners]) listener()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }
    })()

    /**
     * The stored title of one Session, or '' when the row is gone.
     * @param {object} ctx - the plugin context.
     * @param {string} sessionId - the Session.
     * @returns {string} the title.
     */
    function titleOf(ctx, sessionId) {
      try {
        const list = ctx.get('sessions')?.list?.getSnapshot?.()
        const title = list?.byId?.[sessionId]?.title
        return typeof title === 'string' ? title : ''
      } catch {
        return ''
      }
    }

    /**
     * Whether the archive set already holds this Session.
     * @param {object} ctx - the plugin context.
     * @param {string} sessionId - the Session.
     * @returns {boolean} true when it is archived.
     */
    function isArchived(ctx, sessionId) {
      try {
        const archived = ctx.get('workspaces')?.list?.getSnapshot()?.archivedSessionIds
        return Array.isArray(archived) && archived.includes(sessionId)
      } catch {
        return false
      }
    }

    /**
     * Archive one Session through the Workspace services.
     *
     * The Workspace UI service is preferred: it also drops the Session from the
     * main pane, which is what the shipped archive does when the archived
     * Session is the one on screen. The registry below it is the fallback for a
     * profile without the UI half.
     * @param {object} ctx - the plugin context.
     * @param {string} sessionId - the Session.
     * @param {{stopActivity?: boolean}} options - passed to the Host.
     * @returns {Promise<void>} resolves once the archive is committed.
     */
    async function archiveSession(ctx, sessionId, options) {
      const ui = ctx.get('uiWorkspace')
      if (ui !== undefined && typeof ui.archiveSession === 'function') return ui.archiveSession(sessionId, options)
      const workspaces = ctx.get('workspaces')
      if (workspaces !== undefined && typeof workspaces.archiveSession === 'function') return workspaces.archiveSession(sessionId, options)
      throw new Error('no workspace archive service is available')
    }

    /**
     * The activity list behind a "this Session is still working" refusal.
     * @param {unknown} error - whatever the archive call threw.
     * @returns {object[] | undefined} the reported items, or undefined when the
     *   refusal was for another reason.
     */
    function activityOf(error) {
      if (error?.rpcError?.code !== 'workspace/session-active') return undefined
      const activity = error.rpcError.details?.activity
      return Array.isArray(activity) ? activity : undefined
    }

    /**
     * One line per reported activity kind, for the dialog's list.
     * @param {object[]} activity - the Host-reported items.
     * @returns {string[]} the lines.
     */
    function activityLines(activity) {
      const counts = new Map()
      for (const entry of activity) {
        const kind = typeof entry?.kind === 'string' ? entry.kind : 'other'
        const size = Array.isArray(entry?.items) && entry.items.length > 0 ? entry.items.length : 1
        const seen = counts.get(kind) ?? { size: 0, other: 0 }
        if (kind === 'turn' || kind === 'subagent' || kind === 'job' || kind === 'schedule') seen.size += size
        else seen.other += 1
        counts.set(kind, seen)
      }
      const lines = []
      const turn = counts.get('turn')
      if (turn !== undefined) lines.push(text('forkArchiveActivityTurn'))
      const subagents = counts.get('subagent')
      if (subagents !== undefined) lines.push(text('forkArchiveActivitySubagents', { n: subagents.size }))
      const jobs = counts.get('job')
      if (jobs !== undefined) lines.push(text('forkArchiveActivityJobs', { n: jobs.size }))
      const schedules = counts.get('schedule')
      if (schedules !== undefined) lines.push(text('forkArchiveActivitySchedules', { n: schedules.size }))
      for (const [kind, seen] of counts) {
        if (kind === 'turn' || kind === 'subagent' || kind === 'job' || kind === 'schedule') continue
        lines.push(text('forkArchiveActivityOther', { n: seen.other, kind }))
      }
      return lines
    }

    /**
     * Archive the Session a fork just left behind. Resolves either way: a fork
     * that succeeded keeps its result even when archiving fails.
     * @param {object} ctx - the plugin context.
     * @param {string} sourceId - the forked Session.
     * @param {string} childId - the new branch.
     * @returns {Promise<void>} resolves once the outcome is known.
     */
    async function archiveSource(ctx, sourceId, childId) {
      if (typeof sourceId !== 'string' || sourceId === '' || sourceId === childId) return
      if (isArchived(ctx, sourceId)) {
        reportClient({ phase: 'fork-archive', component: 'already-archived' })
        return
      }
      try {
        await archiveSession(ctx, sourceId, {})
        reportClient({ phase: 'fork-archive', component: 'archived' })
      } catch (error) {
        const activity = activityOf(error)
        if (activity === undefined) {
          reportClient({ phase: 'fork-archive', component: 'failed', error: String(error?.message ?? error) })
          return
        }
        pendingDialog.set({
          sessionId: sourceId,
          displayTitle: titleOf(ctx, sourceId),
          activity,
        })
        reportClient({ phase: 'fork-archive', component: 'needs-confirmation' })
      }
    }

    /**
     * The frame-wide confirmation for a source Session that is still working.
     * It renders nothing while no fork left a refusal behind.
     */
    function ForkArchiveDialog() {
      const [pending, setPending] = React.useState(pendingDialog.get())
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      // Two clicks in one frame collapse into a single stop-and-archive request.
      const busyRef = React.useRef(false)

      React.useEffect(
        () =>
          pendingDialog.subscribe(() => {
            setPending(pendingDialog.get())
            setError('')
            setBusy(false)
            busyRef.current = false
          }),
        [],
      )

      if (pending === null) return null

      const title = pending.displayTitle === '' ? '' : pending.displayTitle
      const description = title === '' ? text('forkArchiveBodyUntitled') : text('forkArchiveBody', { title })
      const lines = activityLines(pending.activity)

      const confirm = async () => {
        if (busyRef.current) return
        busyRef.current = true
        setBusy(true)
        setError('')
        try {
          await archiveSession(pluginContext, pending.sessionId, { stopActivity: true })
          pendingDialog.set(null)
          reportClient({ phase: 'fork-archive', component: 'stopped-and-archived' })
        } catch (failure) {
          const activity = activityOf(failure)
          if (activity !== undefined) setError(text('forkArchiveStillActive'))
          else setError(text('forkArchiveFailed') + ': ' + String(failure?.message ?? failure))
          reportClient({ phase: 'fork-archive', component: 'stop-failed', error: String(failure?.message ?? failure) })
        } finally {
          busyRef.current = false
          setBusy(false)
        }
      }

      if (Modal === null || Button === null) {
        reportNoPrimitives('fork-archive dialog')
        return null
      }

      return h(Modal, {
        open: true,
        title: text('forkArchiveTitle'),
        closeLabel: text('close'),
        onClose: () => {
          // Closing while the archive is in flight would hide the only place its
          // outcome is reported.
          if (busyRef.current) return
          pendingDialog.set(null)
        },
        children: [
          h('p', { style: { margin: 0, color: 'var(--dsw-alias-label-secondary)' } }, description),
          lines.length === 0
            ? null
            : h(
                'div',
                { style: { marginTop: 8 } },
                h('p', { style: { margin: 0, color: 'var(--dsw-alias-label-secondary)' } }, text('forkArchiveActivity')),
                h(
                  'ul',
                  { style: { margin: '4px 0 0', paddingLeft: 18, color: 'var(--dsw-alias-label-secondary)' } },
                  lines.map((line, index) => h('li', { key: String(index) }, line)),
                ),
              ),
          error === ''
            ? null
            : h('div', { role: 'alert', style: { marginTop: 8, color: 'var(--dsw-alias-state-error-primary)' } }, error),
        ],
        footer: h(
          React.Fragment,
          null,
          h(
            Button,
            {
              variant: 'outline',
              disabled: busy,
              'data-modal-autofocus': true,
              onClick: () => pendingDialog.set(null),
            },
            text('forkArchiveKeep'),
          ),
          h(
            Button,
            { variant: 'primary', disabled: busy, onClick: confirm },
            busy ? text('forkArchiveArchiving') : text('forkArchiveStop'),
          ),
        ),
      })
    }

    /**
     * Register the wrapper and the dialog. The wrapper lives on the Sessions
     * service, so this chunk uninstalls it with the plugin fiber.
     * @param {object} ctx - the plugin context.
     * @param {object} rt - the shared runtime from the entry.
     * @returns {void}
     */

    function mount(ctx, rt) {
      runtime = rt
      Modal = rt.Modal
      Button = rt.Button
      pluginContext = ctx
      rt.mountSlot('shell.overlay', () =>
        ctx.slots.register({ name: 'shell.overlay', id: 'dsh-desktop-plus-fork-archive-dialog', order: 1001 }, ForkArchiveDialog),
      )
      ctx.inject(['sessions'], (scoped) => {
        const sessions = scoped.get('sessions')
        if (sessions === undefined || typeof sessions?.fork !== 'function') {
          reportClient({ phase: 'fork-archive', component: 'sessions-unavailable' })
          return
        }
        if (sessions.fork[WRAPPED] === true) {
          reportClient({ phase: 'fork-archive', component: 'already-wrapped' })
          return
        }
        const original = sessions.fork
        const wrapped = async function forkWithArchive(options) {
          const childId = await original.call(sessions, options)
          await archiveSource(ctx, options?.sessionId, childId)
          return childId
        }
        Object.defineProperty(wrapped, WRAPPED, { value: true })
        // An own property shadows the class method; `defineProperty` also covers a
        // service that comes back non-writable.
        try {
          Object.defineProperty(sessions, 'fork', { value: wrapped, writable: true, configurable: true, enumerable: true })
        } catch {
          try {
            sessions.fork = wrapped
          } catch (error) {
            reportClient({ phase: 'fork-archive', component: 'wrap-failed', error: String(error?.message ?? error) })
            return
          }
        }
        scoped.effect(
          () => () => {
            if (sessions.fork !== wrapped) return
            try {
              Object.defineProperty(sessions, 'fork', { value: original, writable: true, configurable: true, enumerable: true })
            } catch {
              // The wrapper stays mounted even when a restore is refused: the
              // plugin context goes away with it anyway.
            }
          },
          'dsh-desktop-plus: fork archive wrapper',
        )
        reportClient({ phase: 'fork-archive', component: 'wrapped' })
      })
    }

    return { mount }
  },
})
