/**
 * Web client chunk: a new conversation asks the Host to set its approval preset.
 *
 * Loaded by `lib/client.js` through `require.async('./client.approval.js')`.
 *
 * The Host half applies the preset when sessions are created or when their agent
 * agent is announced. Those two events cover most paths and leave out the one the
 * user notices: "New Session" reuses the workspace's blank session while its
 * agent is still live, so the session arrives with neither a `session/created`
 * nor an `agent/created` event and keeps whatever permission it was left on.
 * This chunk therefore watches the action itself: every New Session entry point
 * (the header button, the `session.new` shortcut, the brand click, a workspace
 * row's plus) goes through `ctx.sessions.create()` in
 * `dsh-api-session-controller`, so this chunk wraps that one method and reports
 * the resulting id to the Host.
 *
 * The Host owns the decision: it verifies the session is still blank and owns the
 * retry logic for a preset table that has yet to list the preset. A preset the
 * user picks stays picked — this call happens at the moment a conversation
 * starts, which is exactly when the default belongs.
 *
 * The wrapper is transparent: it resolves with the same session id, rethrows the
 * same create failure, and leaves the new session intact when the apply call
 * itself fails.
 */
window.__ModuleLoader__.load({
  id: 'dsh-desktop-plus',
  chunk: 'client.approval.js',
  factory(require) {
    /** Mirrors `ROUTE_PREFIX` in `lib/config.js`, kept equal at edit time by hand. */
    const SET_APPROVAL_ROUTE = '/dsh-desktop-plus/set-approval'

    /** Marks the wrapper this chunk installed on the Sessions service. */
    const WRAPPED = Symbol.for('dsh-desktop-plus.setApproval')

    let runtime = null

    /**
     * Ask the Host to set the approval preset of one just-started Session.
     * @param {string} sessionId - the Session the client created or reused.
     * @returns {Promise<void>} resolves once the Host answers; a refusal arrives through the reporter, so the promise always fulfils.
     */
    async function askHost(sessionId) {
      try {
        const outcome = await runtime.requestJson(SET_APPROVAL_ROUTE, { sessionId })
        if (outcome?.ok !== true) {
          runtime.reportClient({
            phase: 'set-approval',
            component: 'refused',
            sessionId,
            status: outcome?.status,
            reason: outcome?.value?.reason ?? null,
          })
        }
      } catch (error) {
        runtime.reportClient({ phase: 'set-approval', component: 'request-failed', sessionId, error: String(error?.message ?? error) })
      }
    }

    /**
     * Wrap the one method every New Session entry point calls.
     * @param {object} ctx - the plugin context.
     * @param {object} rt - the shared runtime from the entry.
     * @returns {void}
     */
    function mount(ctx, rt) {
      runtime = rt
      ctx.inject(['sessions'], (scoped) => {
        const sessions = scoped.get('sessions')
        if (sessions === undefined || typeof sessions?.create !== 'function') {
          rt.reportClient({ phase: 'set-approval', component: 'sessions-unavailable' })
          return
        }
        if (sessions.create[WRAPPED] === true) {
          rt.reportClient({ phase: 'set-approval', component: 'already-wrapped' })
          return
        }
        const original = sessions.create
        const wrapped = async function createWithBlankPreset(options) {
          const sessionId = await original.call(sessions, options)
          // Awaited so the Host switch lands first: a fast pick then overwrites
          // the default instead of racing it.
          await askHost(sessionId)
          return sessionId
        }
        Object.defineProperty(wrapped, WRAPPED, { value: true })
        // An own property shadows the class method; `defineProperty` also covers a
        // service that comes back non-writable.
        try {
          Object.defineProperty(sessions, 'create', { value: wrapped, writable: true, configurable: true, enumerable: true })
        } catch {
          try {
            sessions.create = wrapped
          } catch (error) {
            rt.reportClient({ phase: 'set-approval', component: 'wrap-failed', error: String(error?.message ?? error) })
            return
          }
        }
        scoped.effect(
          () => () => {
            if (sessions.create !== wrapped) return
            try {
              Object.defineProperty(sessions, 'create', { value: original, writable: true, configurable: true, enumerable: true })
            } catch {
              // The wrapper stays mounted even when a restore is refused: the
              // plugin context goes away with it anyway.
            }
          },
          'dsh-desktop-plus: blank preset wrapper',
        )
        rt.reportClient({ phase: 'set-approval', component: 'wrapped' })
      })
    }

    return { mount }
  },
})
