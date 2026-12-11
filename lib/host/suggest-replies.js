/**
 * `suggest_replies`: the candidate replies an agent offers at the end of an answer.
 *
 * The model proposes short, self-contained sentences; the user clicks one and it
 * is sent as an ordinary message. Sending stays with the browser half: it writes
 * the text into the composer and calls the composer's own submit, so a candidate
 * carries exactly the privilege of typing the same words.
 *
 * Three decisions shape this module:
 *
 * - **The log is the only state.** An accepted call is a logged `tool/call` and
 *   its `tool/result`; the projection folds those into the offer the browser
 *   reads. The disk keeps no second copy, so the projection and the Session
 *   always agree.
 * - **Every offer is kept, filed under the turn that produced it.** The browser
 *   half renders the rows under that turn's answer, so an offer stays a record of
 *   the conversation: the offer nobody answered keeps showing as un-chosen, and
 *   the answer the user did pick is derived from the next human message, leaving
 *   the log as written.
 * - **Two channels, split by what each one can carry.** The guide states *when* a
 *   call is worth making and rides runtime context, because that is the only channel
 *   left once the preset's section is `complete` and the PTC executor documents every
 *   nested tool in sections the preset drops. The description states the shape, the
 *   quality rules and the count limits: it is what a profile with a normal preset
 *   reads, and it is the tool contract either way. Neither is a steered step: a steer
 *   is a message appended to the conversation, so it re-reads the whole context on
 *   every turn.
 *
 * @module dsh-desktop-plus/host/suggest-replies
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SUGGEST_REPLIES_PROJECTION, SUGGEST_REPLIES_TOOL } from '../config.js'

/**
 * Fewest candidates that make a row worth showing.
 *
 * A set of one offers the user no choice worth clicking, and a lone closing row
 * costs more space than it earns, so a set below this floor stops at the log. A
 * deployment that caps
 * `maxOptions` at one keeps its single row, because there the cap is the point.
 * @param {number} [maxOptions] - the deployment's cap.
 * @returns {number} the floor, 1 or 2.
 */
function suggestionsFloor(maxOptions) {
  const cap = Number.isFinite(maxOptions) ? Math.max(1, Math.trunc(maxOptions)) : 3
  return Math.min(2, cap)
}

/** Hard ceiling on candidates per call; the browser half reserves this many shortcuts. */
const MAX_SUGGESTIONS = 5

/**
 * Most offers one Session keeps. Older offers fall off the front so a very long
 * Session keeps its checkpoint bounded; the browser half shows a set only under a
 * turn the log still holds.
 */
const MAX_OFFERS = 200

/** Most in-flight tool calls remembered for the PTC turn lookup. */
const MAX_OPEN_CALLS = 64

/** Longest accepted candidate text, in characters. */
const MAX_TEXT = 200

/** Longest accepted second line, in characters. */
const MAX_DESCRIPTION = 60

/**
 * Whether one agent runs in a delegated session.
 *
 * Two marks say so and both are read. The durable one sits in the Session
 * header: the host stamps `origin: 'subagent'` and `delegationDepth` there when
 * it delegates, while the Session object itself carries no `origin` of its own —
 * reading `session.origin` returns undefined for every agent, so that spelling
 * of this check passes a subagent and disappears without a word. The other mark
 * sits on the agent's own options: `subagentDepth` may only deepen the count, so
 * a child created by code that skipped the header's depth is still caught.
 *
 * Together they reproduce `delegationDepthOf` from `@deepseek-ai/dsh-subagent`
 * without importing it, which keeps this bundle's dependencies at the tool and
 * message registries. A malformed runtime depth is ignored here rather than
 * thrown: this is a guard, and `delegationDepthOf` remains the place where a
 * bad value fails loud.
 * @param {{session?: {header?: {origin?: string, delegationDepth?: number}}, options?: {subagentDepth?: number}} | undefined} agent - the agent whose marks to read.
 * @returns {boolean} true for an agent running in a delegated session.
 */
function isSubagentAgent(agent) {
  const header = agent?.session?.header
  if (header?.origin === 'subagent') return true
  if ((header?.delegationDepth ?? 0) > 0) return true
  const runtime = agent?.options?.subagentDepth
  return typeof runtime === 'number' && runtime > 0
}

/**
 * Read one error as a log line.
 * @param {unknown} error - anything thrown.
 * @returns {string} the message.
 */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Normalize one call's arguments into candidates the projection and the browser can trust.
 *
 * Text is trimmed and capped, blanks and duplicates are dropped, and only the
 * first `recommended` flag survives: two highlighted rows would say nothing.
 * @param {unknown} input - the call arguments (`{options}`, or its `candidates` alias).
 *
 * Both keys are read and concatenated, `options` first: the alias exists because the
 * model is told nothing about this schema under the PTC executor, so a call that names
 * the list `candidates` should arrive, not fail at the binding.
 * @param {number} [limit] - most candidates to keep; defaults to {@link MAX_SUGGESTIONS}.
 * @returns {{text: string, description: string, recommended: boolean}[]} the candidates.
 */
function normalizeSuggestions(input, limit = MAX_SUGGESTIONS) {
  const cap = Math.min(MAX_SUGGESTIONS, Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : MAX_SUGGESTIONS)))
  const raw = [input?.options, input?.candidates].flatMap(value => Array.isArray(value) ? value : [])
  const seen = new Set()
  const options = []
  for (const entry of raw) {
    if (options.length >= cap) break
    const text = typeof entry?.text === 'string' ? entry.text.trim().slice(0, MAX_TEXT) : ''
    if (text === '' || seen.has(text)) continue
    seen.add(text)
    const description = typeof entry?.description === 'string' ? entry.description.trim().slice(0, MAX_DESCRIPTION) : ''
    const recommended = entry?.recommended === true && options.every(option => option.recommended === false)
    options.push({ text, description, recommended })
  }
  return options
}

/**
 * Validate one stored candidate.
 * @param {unknown} value - a candidate from the fold or a restored checkpoint.
 * @returns {{text: string, description: string, recommended: boolean}} the candidate.
 */
function parseSuggestion(value) {
  const text = typeof value?.text === 'string' ? value.text : ''
  if (text === '') throw new Error('dsh-desktop-plus: a stored candidate reply has no text')
  return {
    text,
    description: typeof value?.description === 'string' ? value.description : '',
    recommended: value?.recommended === true,
  }
}

/**
 * Read one call's arguments from either log shape.
 *
 * A Native call logs `tool/call` with a JSON string; a PTC-mode Session logs
 * the nested call as `tool/ptc-dispatch` carrying the parsed object.
 * @param {object} data - the event's `data`.
 * @returns {object | null} the parsed arguments, or null when unreadable.
 */
function argumentsOf(data) {
  const raw = data?.arguments
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') return typeof raw === 'object' ? raw : null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * Validate one stored offer.
 * @param {unknown} value - an offer from the fold or a restored checkpoint.
 * @returns {{turn: number, insertOnly: boolean, settled: boolean, chosen: number, answerSeq: number | null, options: {text: string, description: string, recommended: boolean}[]}} the offer.
 */
function parseStoredOffer(value) {
  const options = Array.isArray(value?.options) ? value.options.map(parseSuggestion) : []
  if (options.length === 0) throw new Error('dsh-desktop-plus: a stored candidate offer has no options')
  const chosen = Number.isInteger(value?.chosen) && value.chosen >= 0 && value.chosen < options.length ? value.chosen : -1
  return {
    turn: Number.isFinite(value?.turn) ? value.turn : 0,
    insertOnly: value?.insertOnly === true,
    settled: value?.settled === true,
    chosen,
    answerSeq: Number.isFinite(value?.answerSeq) ? value.answerSeq : null,
    options,
  }
}

/**
 * Client view: every offer this Session produced, oldest first.
 *
 * The browser half picks the entry whose `turn` is the turn it is rendering, so
 * one array serves the whole transcript and a row set costs no extra round trip.
 */
const offersView = {
  parse(value) {
    return Array.isArray(value) ? value.map(parseStoredOffer) : []
  },
}

/** Fold state, and the validator a restored checkpoint is read through. */
const stateSchema = {
  parse(value) {
    const pending = value?.pending ?? null
    const openCalls = {}
    for (const [callId, turn] of Object.entries(value?.openCalls ?? {})) {
      if (typeof callId === 'string' && Number.isFinite(turn)) openCalls[callId] = turn
    }
    return {
      inheritedEventCount: Number.isFinite(value?.inheritedEventCount) ? value.inheritedEventCount : 0,
      offers: Array.isArray(value?.offers) ? value.offers.map(parseStoredOffer) : [],
      openCalls,
      pending: pending === null
        ? null
        : {
          callId: String(pending.callId ?? ''),
          turn: Number.isFinite(pending.turn) ? pending.turn : 0,
          options: (Array.isArray(pending.options) ? pending.options : []).map(parseSuggestion),
        },
    }
  },
}

/**
 * Remember which turn an in-flight tool call belongs to.
 *
 * A PTC sub-dispatch arrives with no turn of its own, so the parent call's turn —
 * remembered while that call is in flight — files its candidates under the turn
 * whose answer they answer.
 * @param {Record<string, number>} openCalls - calls started and not yet settled.
 * @param {string} callId - the call.
 * @param {number} turn - the turn that is running it.
 * @returns {Record<string, number>} the same object when nothing changed.
 */
function rememberOpenCall(openCalls, callId, turn) {
  if (openCalls[callId] === turn) return openCalls
  const next = { ...openCalls, [callId]: turn }
  const keys = Object.keys(next)
  if (keys.length <= MAX_OPEN_CALLS) return next
  const trimmed = {}
  for (const key of keys.slice(keys.length - MAX_OPEN_CALLS)) trimmed[key] = next[key]
  return trimmed
}

/**
 * Forget one settled call.
 * @param {Record<string, number>} openCalls - calls started and not yet settled.
 * @param {string} callId - the call that answered.
 * @returns {Record<string, number>} the same object when the call was not remembered.
 */
function withoutOpenCall(openCalls, callId) {
  if (openCalls[callId] === undefined) return openCalls
  const next = { ...openCalls }
  delete next[callId]
  return next
}

/**
 * Resolve the turn a PTC sub-dispatch belongs to.
 * @param {Record<string, number>} openCalls - calls started and not yet settled.
 * @param {object} data - the dispatch event's `data`.
 * @returns {number | null} the turn, or null when neither parent is remembered.
 */
function turnOfOpenCall(openCalls, data) {
  for (const callId of [data?.parentCallId, data?.rootCallId]) {
    const turn = openCalls[String(callId ?? '')]
    if (Number.isFinite(turn)) return turn
  }
  return null
}

/**
 * File one offer into the Session's list.
 *
 * One offer per turn: a second set in the same turn replaces the first, because
 * two row sets under one answer would present a choice nobody asked for. The
 * oldest offers fall off beyond {@link MAX_OFFERS}.
 * @param {object} state - the fold state.
 * @param {{turn: number, insertOnly: boolean, chosen: number, options: object[]}} offer - the offer to file.
 * @returns {object} the next state.
 */
function withOffer(state, offer) {
  const offers = state.offers.slice()
  const at = offers.findIndex(entry => entry.turn === offer.turn)
  if (at >= 0) offers[at] = offer
  else offers.push(offer)
  return { ...state, offers: offers.length > MAX_OFFERS ? offers.slice(offers.length - MAX_OFFERS) : offers }
}

/**
 * Read the model-facing text of one user message.
 * @param {object} data - the `user/message` event's `data`.
 * @returns {string} the text blocks joined, trimmed.
 */
function textOfUserMessage(data) {
  const blocks = Array.isArray(data?.content) ? data.content : []
  return blocks
    .filter(block => block?.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

/**
 * Read the surface range one event replaces, if it replaces one.
 *
 * A retraction (this bundle's own, or a compaction) appends a message event whose
 * `surfaceOp` covers the tail it hides. That range is the only durable fact
 * about what left the conversation, so it is what un-answers a set.
 * @param {object} event - a committed Session event.
 * @returns {{start: number, end: number} | null} the shadowed range, or null for an append.
 */
function replacedRange(event) {
  const op = event?.surfaceOp
  if (op === null || typeof op !== 'object' || op.op !== 'replace') return null
  const start = Number(op.startSeq)
  const end = Number(op.endSeq)
  return Number.isFinite(start) && Number.isFinite(end) && start <= end ? { start, end } : null
}

/**
 * Put back every choice a shadowed range took away.
 *
 * Retraction is the user taking a message back, so an answer that no longer sits
 * in the conversation stops counting as a choice: the set returns to un-answered
 * and the browser half offers its candidates again. Every record stays — the rows,
 * the text and the fact that it was once answered keep their place in the log.
 * @param {object} state - the fold state.
 * @param {{start: number, end: number}} range - the surface range that was replaced.
 * @returns {object} the next state, or the same state when no answer fell inside.
 */
function revertShadowed(state, range) {
  let changed = false
  const offers = state.offers.map((offer) => {
    if (offer.answerSeq === null || offer.answerSeq < range.start || offer.answerSeq > range.end) return offer
    changed = true
    return { ...offer, settled: false, chosen: -1, answerSeq: null }
  })
  return changed ? { ...state, offers } : state
}

/**
 * Record what one human message did to the candidate offers.
 *
 * The choice is derived, with the log left as written: a click sends the
 * candidate's text as an ordinary message, so the message that reuses one of the
 * candidates exactly is the click. Three shapes exist, in this order:
 *
 * - the open (newest, unanswered) set contains that text — it was answered with
 *   that candidate, and the set is settled with the choice marked;
 * - an older set contains it — the user came back for a candidate they passed
 *   over earlier, so that set gains its choice while the open set settles
 *   un-chosen, because this message answered the newer offer in its own words;
 * - nobody offered that text — the open set settles un-chosen: a message written
 *   in the user's own words answers an offer just as definitively as a click, and
 *   guessing which candidate was meant would put words in the user's mouth.
 *
 * The answering message's seq is kept on the set, because a retraction shadows a
 * surface range and only that seq says whether this answer is still in the
 * conversation: see {@link revertShadowed}.
 *
 * @param {object} state - the fold state.
 * @param {string} text - the user message's text.
 * @param {number | null} seq - the answering `user/message` event's seq.
 * @returns {object} the next state, or the same state when nothing changed.
 */
function recordAnswer(state, text, seq) {
  if (text === '') return state
  const offers = state.offers.slice()
  let open = offers.length - 1
  while (open >= 0 && offers[open].settled) open -= 1
  const matchIn = at => offers[at].options.findIndex(option => option.text === text)

  if (open >= 0) {
    const hit = matchIn(open)
    if (hit >= 0) {
      offers[open] = { ...offers[open], settled: true, chosen: hit, answerSeq: seq }
      return { ...state, offers }
    }
  }
  // The open set holds no such sentence; an earlier one may.
  for (let at = offers.length - 1; at >= 0; at -= 1) {
    if (at === open) continue
    const hit = matchIn(at)
    if (hit < 0) continue
    if (open >= 0) offers[open] = { ...offers[open], settled: true, chosen: -1, answerSeq: seq }
    if (offers[at].chosen === hit && offers[at].settled) return state
    offers[at] = { ...offers[at], settled: true, chosen: hit, answerSeq: seq }
    return { ...state, offers }
  }
  if (open < 0) return state
  offers[open] = { ...offers[open], settled: true, chosen: -1, answerSeq: seq }
  return { ...state, offers }
}

/**
 * Fold this Session's candidate offers.
 *
 * `tool/call` remembers the arguments of a call that has not answered yet and
 * which turn is running it; `tool/result` files that call's candidates under the
 * turn; a PTC Session logs one `tool/ptc-dispatch` instead and is filed under the
 * parent call's turn; a human `user/message` settles the open offer and marks the
 * candidate it reuses — including a candidate an earlier set offered, which is how
 * an answer given later still lands on the set it belongs to. A replacement event
 * (a retraction) un-answers the sets whose answering message it shadowed, so a
 * candidate taken back can be picked again. Offers stay put as the conversation
 * moves on — the browser half shows them as the record they are. Events that concern us leave the state reference untouched, so
 * the registry's `Object.is` gate does no work.
 *
 * @param {{insertOnly: boolean}} config - the browser behaviour carried with each offer, so the client half needs no Host round trip.
 * @returns {object} the projection definition handed to `ctx.sessionProjections.register`.
 */
function createSuggestRepliesProjection(config) {
  const insertOnly = config?.insertOnly === true
  // A one-option set offers no choice; the browser half hides it, whatever an
  // older build or a hand-made call managed to log.
  const floor = suggestionsFloor(config?.maxOptions)
  return {
    key: SUGGEST_REPLIES_PROJECTION,
    stateVersion: 4,
    stateSchema,
    init: (_header, inheritedEventCount) => ({
      inheritedEventCount: Number.isFinite(inheritedEventCount) ? inheritedEventCount : 0,
      offers: [],
      openCalls: {},
      pending: null,
    }),
    apply: (state, event) => {
      // A forked Session inherits the parent's log up to the cut. Those events
      // belong to the parent's conversation, so they offer nothing here.
      if (Number.isFinite(state?.inheritedEventCount) && Number.isFinite(event?.seq) && event.seq < state.inheritedEventCount) return state
      // A replacement hides a tail of the surface: whatever it hides leaves the
      // conversation, so the answers it shadowed stop counting.
      const shadowed = replacedRange(event)
      if (shadowed !== null) return revertShadowed(state, shadowed)
      switch (event?.type) {
        case 'turn/start':
          // A call left open across a turn boundary settles nowhere, so its turn
          // drops from memory.
          return state.pending === null && Object.keys(state.openCalls).length === 0
            ? state
            : { ...state, pending: null, openCalls: {} }
        case 'tool/call': {
          if (typeof event.data?.name !== 'string') return state
          const callId = String(event.data.callId ?? '')
          const turn = Number.isFinite(event.data.turn) ? event.data.turn : 0
          const openCalls = callId === '' ? state.openCalls : rememberOpenCall(state.openCalls, callId, turn)
          if (event.data.name !== SUGGEST_REPLIES_TOOL) return openCalls === state.openCalls ? state : { ...state, openCalls }
          const raw = argumentsOf(event.data)
          const options = raw === null ? [] : normalizeSuggestions(raw)
          // Malformed model JSON failed in the tool as well; it offers nothing.
          if (options.length < floor) return openCalls === state.openCalls ? state : { ...state, openCalls }
          return { ...state, openCalls, pending: { callId, turn, options } }
        }
        case 'tool/result': {
          const callId = String(event.data?.message?.toolCallId ?? '')
          const openCalls = callId === '' ? state.openCalls : withoutOpenCall(state.openCalls, callId)
          const settled = state.pending !== null && state.pending.callId === callId ? state.pending : null
          if (settled === null) return openCalls === state.openCalls ? state : { ...state, openCalls }
          if (event.data.message.isError === true) return { ...state, openCalls, pending: null }
          return withOffer({ ...state, openCalls, pending: null }, {
            turn: Number.isFinite(event.data.turn) ? event.data.turn : settled.turn,
            insertOnly,
            settled: false,
            chosen: -1,
            answerSeq: null,
            options: settled.options,
          })
        }
        // A PTC-mode Session never logs a plain `tool/call` for a nested tool:
        // one dispatch event carries the arguments, the outcome and the content.
        case 'tool/ptc-dispatch': {
          if (event.data?.name !== SUGGEST_REPLIES_TOOL) return state
          if (event.data.isError === true) return state
          const raw = argumentsOf(event.data)
          if (raw === null) return state
          const options = normalizeSuggestions(raw)
          if (options.length < floor) return state
          const turn = turnOfOpenCall(state.openCalls, event.data)
          if (turn === null) return state
          return withOffer({ ...state, pending: null }, { turn, insertOnly, settled: false, chosen: -1, answerSeq: null, options })
        }
        // Injected context (`agent.inject()`, skill content, notices) is logged as
        // a user message too, and only a human's own sentence is a click.
        case 'user/message':
          return event.data?.source?.kind === 'user'
            ? recordAnswer(state, textOfUserMessage(event.data), Number.isFinite(event.seq) ? event.seq : null)
            : state
        default:
          return state
      }
    },
    wire: { summary: false, viewSchema: offersView, view: state => state.offers },
  }
}

/** What a candidate has to be, whenever it is called. */
const QUALITY_RULES = [
  'Each text is sent verbatim as one user message, so make it a self-contained sentence — "Go with plan A", "Hold off and send me the data first" — never a fragment, and never a restatement of something you already said.',
  'Candidates must genuinely differ: the same meaning in different words counts as one candidate.',
  'description is the line rendered under a candidate. Use it for the cost, the precondition or the outcome, so the user can choose from that line alone. It may be omitted.',
  'This step calls this tool only: do not rewrite the answer body, do not call another tool, and do not explain that you are offering candidates.',
  'When you need structured information from the user, keep using ask_user_question. This tool only offers replies that fit in one sentence.',
]

/**
 * What the model reads about the shape of a call.
 *
 * The guide states *when* a call is worth making; this text states only the shape of
 * one, so the two never argue. Nothing here grants permission to skip — a contract
 * that also hands out permission is how an earlier build ended up offering no
 * candidates at all.
 * @param {number} cap - most candidates one call may offer.
 * @param {number} floor - fewest candidates that make a row worth showing.
 * @returns {string} the tool description.
 */
/**
 * One candidate, as the parameter schema declares it.
 *
 * A factory rather than one shared object: `options` and its `candidates` alias each
 * get their own copy, so nothing that ever writes into a spec can make the two disagree.
 * @returns {object} the item schema for one candidate reply.
 */
function candidateItemSchema() {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      text: {
        type: 'string',
        required: true,
        description: 'Exactly what gets sent to the user. One complete, self-contained sentence, at most 40 characters.',
      },
      description: {
        type: 'string',
        description: 'The line under the candidate: cost, precondition or outcome, one sentence. Omit it and no second line is shown.',
      },
      recommended: {
        type: 'boolean',
        description: 'Which one you recommend. Mark at most one.',
      },
    },
  }
}

function describeTool(cap, floor) {
  const limit = floor > 1 ? 'At most ' + cap + ', at least ' + floor + '.' : 'At most ' + cap + '.'
  return [
    'Offer the user a few one-click candidate replies so they do not have to type. ' + limit,
    'How to write them:\n' + QUALITY_RULES.map(rule => '- ' + rule).join('\n'),
  ].join('\n\n')
}

/**
 * Register the catalog for this tool's result, which the tool row renders.
 * @param {object} _args - the call arguments.
 * @param {{accepted?: number, recommended?: number}} value - the result.
 * @returns {object[]} the text blocks.
 */
function renderSuggestReplies(_args, value) {
  const accepted = Number.isFinite(value?.accepted) ? value.accepted : 0
  const recommended = Number.isFinite(value?.recommended) && value.recommended > 0 ? '，第 ' + value.recommended + ' 条标为推荐' : ''
  return [{
    type: 'text',
    text: '已提供 ' + accepted + ' 条候选回复' + recommended + '。它们显示在这条回答下面，用户点一下就当作一条普通消息发出；你也可以继续按自己的判断往下做。',
  }]
}

/*
 * The runtime-context half: when a call is worth making.
 *
 * This half used to be its own module (`suggest-replies-guide.js`). It moved here
 * because the two halves ship, configure and fail together: `suggestReplies.guide.*`
 * is a sub-table of this feature's config, this file was the only importer, and the
 * subagent test had been written twice, word for word.
 *
 * **The text is not a hook.** An `agent/turn-stopping` listener that steered one
 * tool-only step per turn bought a guaranteed call at the price of a second full
 * request every turn — 17 of 103 requests in one nine-turn session, about 14% of its
 * tokens, because a steered message re-reads the whole context. Prompt text is read
 * into the cache and afterwards only as cached tokens, and the model decides per turn
 * whether to call the tool at all.
 *
 * **It cannot ride a prompt section.** A preset that owns a `complete: true` section
 * has that section restored as the *whole* system prompt at assembly — see
 * `SystemPrompt.assemble()`, whose returned `sections` is `[completeSection]` — so a
 * section registered here would render and then be dropped without a word.
 *
 * **It cannot ride the tool description either.** Under the PTC tool executor the
 * model is declared exactly one tool, `run_code`; every nested tool is documented in
 * a section (`dsh-tool-executor-ptc` registers `PTC_ONLY` and `TOOLS_SDK`). Under a
 * complete preset section that documentation is dropped too, so the model holds no
 * schema for `suggest_replies` at all: the description has nowhere to land.
 *
 * **So it rides runtime context, written as one line of fact.** Contexts are
 * assembled from their own list, so they survive that preset, and `required: true`
 * keeps them through a suppression pass too. The block they join also carries the
 * working directory, the sandbox policy and the approval mode, and that is why the
 * text is one declarative sentence with no numbering instead of a rule list: it has
 * to read like the rest of the block. This contribution is also the only place the
 * model learns the tool exists, so it names the tool and the count.
 *
 * The file is the product: an operator rewords that line without touching the bundle,
 * and an unreadable or empty file falls back to a built-in line instead of silently
 * silencing the guide.
 */

/** The guide shipped with the bundle: the default, and the starting point for edits. */
const GUIDE_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../prompts/suggest-replies.md')

/** Last resort when even the shipped file cannot be read; one line, like the file. */
const BUILT_IN = 'Candidate replies: in the turn\'s last message, once the body is done and the '
  + 'tool calls have settled, call {{tool}} with candidates ({{range}}: each self-contained, one click '
  + 'away from being sent, genuinely different from the others) when the user is choosing between '
  + 'options, paths or next steps. When in doubt, offer them if they help.'

/** Placeholders the guide may carry; anything else stays literal. */
const PLACEHOLDER = /\{\{(tool|range|maxOptions|minOptions)\}\}/g

/**
 * Where this contribution sorts among the runtime contexts.
 *
 * After the harness facts — working directory 100, sandbox 110, approval 115,
 * subagent delegation 120, harness source 200, web surface 210 — so the guide
 * closes the block.
 */
const CONTEXT_ORDER = 500

/**
 * Read one error as a log line.
 * @param {unknown} error - anything thrown.
 * @returns {string} the message.
 */

/**
 * Fill the placeholders the guide is allowed to use.
 *
 * An unknown placeholder is left as written rather than blanked: a typo should look
 * like a typo to whoever reads the mode's own prompt, not like a gap.
 * @param {string} text - the file's text.
 * @param {{tool: string, range: string, maxOptions: number, minOptions: number}} values - what to substitute.
 * @returns {string} the rendered text.
 */
function substitute(text, values) {
  return text.replace(PLACEHOLDER, (whole, key) => {
    const value = values?.[key]
    return value === undefined || value === null ? whole : String(value)
  })
}

/**
 * Render the candidate count as one phrase: `2 to 3`, or `3` when the bounds meet.
 *
 * A range collapsed to one number has to collapse all the way — "2 to 2" reads like a
 * bug, and a guide that sounds broken is a guide the model skips. The floor still
 * governs the call; it just does not appear when it leaves no choice.
 * @param {{maxOptions?: number, minOptions?: number}} values - the configured bounds.
 * @returns {string} the phrase, or an empty string when no cap is configured.
 */
function rangeOf(values) {
  const cap = Number(values?.maxOptions)
  if (!Number.isFinite(cap)) return ''
  const floor = Number(values?.minOptions)
  return Number.isFinite(floor) && floor > 1 && floor < cap ? floor + ' to ' + cap : String(cap)
}

/**
 * Keep one guide inside the byte budget the configuration allows.
 *
 * The guide is prompt text, paid on every request of every step, so the cap is
 * enforced at read time and the cut lands on a character boundary.
 * @param {string} text - the file's text.
 * @param {number} maxBytes - the configured cap.
 * @returns {string} the text, possibly truncated.
 */
function clamp(text, maxBytes) {
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text
  return Buffer.from(text, 'utf8').subarray(0, maxBytes).toString('utf8').replace(/\uFFFD+$/u, '')
}

/**
 * Report each distinct problem once.
 *
 * The reader runs once per model step, so an undeduplicated warning would repeat
 * for as long as the file stays broken.
 * @param {{warn?: (message: string) => void}} [logger] - where to write.
 * @returns {{report: (signature: string, text: string) => void, clear: () => void}} the reporter.
 */
function createReporter(logger) {
  let last = ''
  return {
    report(signature, text) {
      if (signature === last) return
      last = signature
      logger?.warn?.('dsh-desktop-plus: ' + text)
    },
    clear() {
      last = ''
    },
  }
}

/**
 * Build the reader that renders the guide.
 *
 * The returned function runs during prompt assembly, once per model step, so it
 * does one `stat` and no read while the fingerprint is unchanged. A corrected file
 * takes effect on the next step, at the price of one cache invalidation exactly
 * where the text changed.
 * @param {{file?: string, maxBytes?: number}} options - resolved guide configuration.
 * @param {{tool: string, maxOptions: number, minOptions: number}} values - placeholders to fill.
 * @param {{warn?: (message: string) => void}} [logger] - where to report a broken file.
 * @returns {() => string} the rendered guide.
 */
function createReader(options, values, logger) {
  const path = typeof options?.file === 'string' && options.file.length > 0 ? options.file : GUIDE_FILE
  const maxBytes = Number.isFinite(options?.maxBytes) && options.maxBytes > 0 ? Math.trunc(options.maxBytes) : 8192
  const reporter = createReporter(logger)
  const filled = { ...values, range: rangeOf(values) }
  const unreadable = (error) => {
    reporter.report('read:' + path,
      'cannot read the candidate-reply guide at ' + path + ' (' + messageOf(error) + '); using the built-in default')
    return substitute(BUILT_IN, filled)
  }
  let stamp = ''
  let settled = ''

  return () => {
    let next
    try {
      const info = statSync(path)
      next = path + '|' + info.mtimeMs + '|' + info.size
    } catch (error) {
      return unreadable(error)
    }

    if (next !== stamp) {
      try {
        settled = clamp(readFileSync(path, 'utf8'), maxBytes)
        stamp = next
        reporter.clear()
      } catch (error) {
        return unreadable(error)
      }
      if (settled.trim().length === 0) {
        reporter.report('empty:' + path,
          'the candidate-reply guide at ' + path + ' is empty; using the built-in default')
        return substitute(BUILT_IN, filled)
      }
    }

    return substitute(settled, filled)
  }
}

/**
 * Whether one agent runs in a delegated session.
 *
 * A subagent has no composer above its answer to put candidate rows in, and the
 * tool rejects it outright. Saying so in prose would cost every agent of the tree a
 * sentence on every step, so the contribution renders empty there instead.
 * @param {object | undefined} agent - the agent whose marks to read.
 * @returns {boolean} true for an agent running in a delegated session.
 */

/**
 * Register the guide as one runtime-context contribution.
 *
 * The service is reached through `ctx.inject`'s **scope**, not this plugin's own
 * context: a profile-level bundle's context does not carry `systemPrompt`, and the
 * `TypeError` that follows is swallowed upstream. Every harness plugin that
 * contributes runtime context is written this way.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{enabled?: boolean, file?: string, maxBytes?: number}} options - resolved guide configuration.
 * @param {{tool: string, maxOptions: number, minOptions: number}} values - placeholders to fill.
 * @param {{warn?: (message: string) => void}} [logger] - where to report a broken file.
 * @returns {void}
 */
function installSuggestRepliesGuide(ctx, options, values, logger) {
  if (options?.enabled === false) return
  const render = createReader(options ?? {}, values, logger)
  ctx.inject(['systemPrompt'], (scope) => scope.effect(() => scope.systemPrompt.context({
    name: 'dsh-desktop-plus:suggest-replies',
    order: CONTEXT_ORDER,
    // `context.agent` is the live agent; see the assembly context these callbacks receive.
    text: (context) => isSubagentAgent(context?.agent) ? '' : render(),
    // Prose only: a `{{...}}` the template language does not know stays as written.
    interpolate: false,
    required: true,
  }), 'dsh-desktop-plus: suggest-replies guide'))
}

/**
 * Mount the candidate-reply tool and its projection.
 *
 * Both halves stay optional: a profile that omits the projection service and the
 * tool registry still loads this bundle and simply mounts neither.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{enabled?: boolean, maxOptions?: number, insertOnly?: boolean, guide?: {enabled?: boolean, file?: string, maxBytes?: number}}} options - resolved config.
 * @param {{warn?: (message: string) => void}} [logger] - logger for refused registrations.
 * @returns {() => void} the disposal of everything mounted here.
 */
export function installSuggestReplies(ctx, options, logger) {
  const disposers = []
  const warn = message => logger?.warn?.('dsh-desktop-plus: ' + message)
  // The switch removes every half — tool, projection and guide — so the tool leaves
  // the model's view and the prompt stops carrying the trigger.
  if (options?.enabled === false) return () => {}

  ctx.inject(['sessionProjections'], (scope) => {
    const dispose = scope.effect(() => {
      let handle
      let disposed = false
      Promise.resolve(scope.sessionProjections.register(createSuggestRepliesProjection(options)))
        .then((value) => {
          handle = value
          // The plugin unloaded while registration was still in flight.
          if (disposed) void value.dispose()
        })
        .catch((error) => {
          warn('cannot register the suggest-replies projection: ' + messageOf(error))
        })
      return () => {
        disposed = true
        if (handle !== undefined) void handle.dispose()
      }
    }, 'dsh-desktop-plus: suggest-replies projection')
    disposers.push(dispose)
  })

  const cap = Math.min(MAX_SUGGESTIONS, Math.max(1, Math.trunc(Number.isFinite(options?.maxOptions) ? options.maxOptions : 3)))
  const floor = suggestionsFloor(cap)

  ctx.inject(['tools'], (scope) => {
    const dispose = scope.effect(() => scope.tools.register(defineTool({
      name: SUGGEST_REPLIES_TOOL,
      description: describeTool(cap, floor),
      parameters: {
        options: {
          type: 'array',
          description: '1 to ' + cap + ' candidate replies, ordered by how likely the user is to pick them.',
          items: candidateItemSchema(),
        },
        candidates: {
          type: 'array',
          description: 'Alias of `options`. Concatenated after `options` when both arrive, so either name works.',
          items: candidateItemSchema(),
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            accepted: { type: 'number' },
            recommended: { type: 'number' },
          },
        },
        render: renderSuggestReplies,
      },
      execute: (args, exec) => {
        // A subagent's Session sits outside the surface the rows belong to.
        if (isSubagentAgent(exec?.agent)) {
          throw new Error('suggest_replies 只在用户正在看的会话里使用；子代理不要调用它。')
        }
        const normalized = normalizeSuggestions(args, cap)
        if (normalized.length === 0) {
          throw new Error('suggest_replies 需要一个非空数组：options（别名 candidates），形如 {options: [{text, description?, recommended?}]}。text 必填，是一条会被原样发出去的完整短句。')
        }
        if (normalized.length < floor) {
          throw new Error('suggest_replies 需要至少 ' + floor + ' 条真正不同的候选：只有一条不是选择，直接把它写进回答里，让用户自己说。')
        }
        const recommended = normalized.findIndex(option => option.recommended) + 1
        return { accepted: normalized.length, recommended }
      },
    })), 'dsh-desktop-plus: suggest-replies tool')
    disposers.push(dispose)
  })

  // When to offer candidates rides runtime context, not a prompt section and not the
  // tool description: under a `complete` preset section both of those are dropped at
  // assembly, and the PTC executor documents nested tools in sections too — measured,
  // the model then holds no schema for this tool and never calls it. A failure here
  // must not take the bundle down with it: deletion, retraction and the tool itself
  // stay mounted.
  try {
    installSuggestRepliesGuide(ctx, options?.guide, {
      tool: SUGGEST_REPLIES_TOOL,
      maxOptions: cap,
      minOptions: floor,
    }, logger)
  } catch (error) {
    warn('cannot mount the candidate-reply guide: ' + messageOf(error))
  }

  return () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch (error) {
        warn('cannot dispose a suggest-replies registration: ' + messageOf(error))
      }
    }
  }
}
