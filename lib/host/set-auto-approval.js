/**
 * New sessions get auto approval set for them.
 *
 * The switch does one thing: while a conversation is still blank, put it on
 * `setAutoApproval.preset`. That preset is `auto` by default — the
 * experimental Auto-review mode — so what a user sees is "a new session starts
 * with auto review on". The review itself belongs to
 * `@deepseek-ai/dsh-experimental-auto-review`; this module only chooses the
 * preset, and pointing `preset` at any other preset simply starts new sessions on
 * that one instead.
 *
 * The reserved permission name `auto` belongs to a live plugin:
 * `@deepseek-ai/dsh-permission-presets` lists it only while
 * `@deepseek-ai/dsh-experimental-auto-review` is loaded, so the "default for new
 * sessions" follows whatever the configured table says (workspace-write,
 * danger-full-access, ...). This module fills that gap. It is the port of the
 * standalone `dsh-auto-review-default` plugin, now a switch of this bundle and one
 * profile row fewer.
 *
 * The only predicate is: **a session whose conversation holds no content is
 * blank**. Permission events live outside the surface tree, so a blank session
 * always reads `surface.nodes.length === 0`: that single test covers a fresh
 * session, a reused blank one and a draft alike, and leaves a session with
 * content untouched.
 *
 * Three entry points ask for the switch, and each one defers to the user:
 *
 *   1. `agent/created` with `source: 'startup'` or `'clear'` — a genuinely new
 *      conversation, including one started by a headless client;
 *   2. `setApprovalForStartedSession()`, called by this bundle's Host route — the browser half
 *      wraps `sessions.create()`, the one method every "New Session" entry
 *      point goes through. This is what makes the default come back on a reused
 *      blank session whose agent is still live: that reuse raises no
 *      `agent/created` at all (`claim()` hands back the live agent), which puts
 *      it outside what an event hook can observe.
 *
 * `agent/created` with `source: 'resume'` keeps the current preset. Resuming
 * continues an existing session — it is what switching to another session and
 * back looks like — so the preset the user picked there stays picked.
 *
 * The guarantee this module keeps, and the 0.4.0 port broke it until the
 * permission picker looked broken: a preset in force stays in force. A picker
 * click and this module's own write land as the same `permission/preset` event
 * (the payload is only `{ preset }`, with no actor), so that port had no way to
 * tell a deliberate choice from its own edit and snapped the session back within
 * the same second. A default belongs at the start of a conversation: a preset
 * chosen in a blank session stands until the next new conversation.
 *
 * Sessions with content keep their preset, `compact` keeps it too, and subagent
 * children keep theirs unless `includeSubagents` asks for them (an in-process
 * child runs on a fixed `never` approval policy).
 *
 * Risk: the `auto` preset is experimental — each supported call costs one extra
 * model review request, and it can allow or refuse the wrong thing. Switching away
 * is always available in the picker and in this bundle's config.
 *
 * The `permissionPresets` service is looked up lazily at first use: this bundle
 * also loads into profiles that leave it unmounted, and the rest of the bundle
 * keeps working while this feature stays inert.
 *
 * @module dsh-desktop-plus/host/set-auto-approval
 */

import { errorMessage } from './session-admin.js'

/**
 * Look up one host service; a profile that mounts none reports back nothing.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 * @param {string} name - service name.
 * @returns {object | undefined} the service, when mounted.
 */
function serviceOf(ctx, name) {
  try {
    return typeof ctx.get === 'function' ? ctx.get(name) : undefined
  } catch {
    return undefined
  }
}

/**
 * Append one trace record; the option is diagnostic, so any failure is silent.
 * @param {object} options - resolved `setAutoApproval` options.
 * @param {object} record - the fields to write.
 */
function trace(options, record) {
  if (typeof options.traceFile !== 'string' || options.traceFile === '') return
  try {
    const fs = process.getBuiltinModule?.('node:fs')
    if (fs === undefined) return
    fs.appendFileSync(options.traceFile, JSON.stringify({ at: new Date().toISOString(), ...record }) + '\n')
  } catch {
    // Tracing is a diagnostic aid: it records the decision, while the decision reads only the session.
  }
}

/**
 * Whether the session's conversation is still empty.
 * @param {object} session - a session record.
 * @returns {boolean} true for a blank session.
 */
function isBlank(session) {
  const nodes = session?.surface?.nodes
  return Array.isArray(nodes) && nodes.length === 0
}

/**
 * Whether this session counts as "new" for the configured preset.
 * @param {object} session - a session record.
 * @param {object} options - resolved `setAutoApproval` options.
 * @returns {boolean} whether the preset should be applied.
 */
function adoptable(session, options) {
  if (session === undefined || session === null) return false
  if (session.header?.origin === 'subagent' && options.includeSubagents !== true) return false
  return isBlank(session)
}

/**
 * Keep blank sessions on the configured permission preset.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 * @param {object} options - resolved `setAutoApproval` options.
 * @param {{warn?: (message: string) => void}} [logger] - logger for refusals.
 * @returns {{enabled: boolean, preset: string, info: () => object, setApprovalForStartedSession: (sessionId: string) => object}} the switch, with the one entry point the Host route calls.
 */
export function installSetAutoApproval(ctx, options, logger) {
  const warn = (message) => logger?.warn?.('dsh-desktop-plus: ' + message)
  const state = { enabled: options?.enabled === true, applied: 0, refused: 0 }

  /**
   * Switch one session to the configured preset, retrying until the preset
   * table lists it.
   * @param {object} session - the target session.
   * @param {string} reason - the entry point that asked for the switch.
   * @param {number} attempt - attempts spent so far.
   */
  function applyPreset(session, reason, attempt) {
    const presets = serviceOf(ctx, 'permissionPresets')
    if (presets === undefined || typeof presets.set !== 'function' || typeof presets.current !== 'function') {
      if (attempt < options.retryCount) return retry(session, reason, attempt)
      warn(`permissionPresets is unavailable; left session ${session?.id} unchanged`)
      return
    }

    const names = presets.names
    if (Array.isArray(names) && !names.includes(options.preset)) {
      if (attempt < options.retryCount) return retry(session, reason, attempt)
      warn(`preset "${options.preset}" is not selectable (have: ${names.join(', ')}); left session ${session?.id} unchanged`)
      return
    }

    // Already there: writing again would append a redundant permission event.
    if (presets.current(session) === options.preset) return

    if (options.dryRun) {
      warn(`dry run: would switch session ${session?.id} to "${options.preset}" (${reason})`)
      return
    }

    presets.set(session, options.preset)
    state.applied += 1
    trace(options, {
      event: 'switched',
      via: reason,
      session: session?.id,
      to: options.preset,
      current: presets.current(session),
    })
  }

  /**
   * Retry one attempt later: the service and the preset table both finish
   * loading after this bundle starts.
   * @param {object} session - the target session.
   * @param {string} reason - the entry point that asked for the switch.
   * @param {number} attempt - attempts spent so far.
   */
  function retry(session, reason, attempt) {
    const timer = setTimeout(() => {
      try {
        applyPreset(session, reason, attempt + 1)
      } catch (error) {
        warn(`retry ${attempt} failed: ${errorMessage(error)}`)
      }
    }, options.retryDelayMs)
    timer.unref?.()
  }

  /**
   * Decide, then switch on a later tick: the announcement that triggered this
   * hook is still being published synchronously, and appending a permission
   * event from inside it would re-enter the session store.
   * @param {object} session - the announced session.
   * @param {string} reason - the entry point, for the trace.
   */
  function adopt(session, reason) {
    if (!adoptable(session, options)) return false
    trace(options, {
      event: reason,
      session: session.id,
      seeded: session.header?.isSeeded === true,
      firstLifecycleSeq: session.firstLifecycleSeq,
    })
    const timer = setTimeout(() => {
      try {
        applyPreset(session, reason, 0)
      } catch (error) {
        warn(`${reason} switch failed: ${errorMessage(error)}`)
      }
    }, 0)
    timer.unref?.()
    return true
  }

  if (state.enabled) {
    // `startup` is a new conversation; `clear` empties one, so the next message
    // starts a new one too. `resume` continues one and `compact` trims one, so both
    // keep the preset already in force.
    ctx.on('agent/created', (payload) => {
      try {
        const source = payload?.source
        if (source !== 'startup' && source !== 'clear') return
        adopt(payload?.agent?.session, `agent/created:${String(source)}`)
      } catch (error) {
        warn(`agent/created handling failed: ${errorMessage(error)}`)
      }
    })
  }

  return {
    enabled: state.enabled,
    preset: options.preset,

    /**
     * Diagnostic facts for the bundle's info route.
     * @returns {object} the switch's state.
     */
    info: () => ({
      enabled: state.enabled,
      preset: options.preset,
      includeSubagents: options.includeSubagents === true,
      dryRun: options.dryRun === true,
      applied: state.applied,
      refusedNoSession: state.refused,
    }),

    /**
     * Put one blank session back on the preset — the browser half's "New
     * Session" entry point, which also covers a reused blank session whose
     * agent is still live and raises no creation event.
     * @param {string} sessionId - the Session the client just started.
     * @returns {{accepted: boolean, reason?: string, preset: string, current?: string}} whether a switch was scheduled.
     */
    setApprovalForStartedSession(sessionId) {
      if (!state.enabled) return { accepted: false, reason: 'disabled', preset: options.preset }
      if (typeof sessionId !== 'string' || sessionId === '') {
        state.refused += 1
        return { accepted: false, reason: 'session-missing', preset: options.preset }
      }
      const session = serviceOf(ctx, 'sessions')?.get?.(sessionId)
      if (session === undefined || session === null) {
        state.refused += 1
        return { accepted: false, reason: 'session-unknown', preset: options.preset }
      }
      if (!adoptable(session, options)) {
        state.refused += 1
        return { accepted: false, reason: 'not-blank', preset: options.preset }
      }
      const presets = serviceOf(ctx, 'permissionPresets')
      const current = typeof presets?.current === 'function' ? presets.current(session) : undefined
      if (current === options.preset) return { accepted: true, preset: options.preset, current }
      adopt(session, 'new-session')
      return { accepted: true, preset: options.preset, current }
    },
  }
}
