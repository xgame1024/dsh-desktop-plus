/**
 * `suggest_replies`: the candidate replies an agent offers at the end of an answer.
 *
 * The model proposes short, self-contained sentences; the user clicks one and it
 * is sent as an ordinary message. Nothing here sends anything: the browser half
 * writes the text into the composer and calls the composer's own submit, so a
 * candidate is exactly as privileged as typing the same words.
 *
 * Three decisions shape this module:
 *
 * - **The log is the only state.** An accepted call is a logged `tool/call` and
 *   its `tool/result`; the projection folds those into the offer the browser
 *   reads. Nothing is stored on disk, so nothing can drift from the Session.
 * - **Every offer is kept, filed under the turn that produced it.** The browser
 *   half renders the rows under that turn's answer, so an offer is a record of
 *   the conversation rather than a transient overlay: the offer nobody answered
 *   stays as an un-chosen record, and the answer the user did pick is derived
 *   from the next human message instead of being written back.
 * - **A hook decides when, the description decides what.** `agent/turn-stopping`
 *   is the last point at which a step can still be added, so a listener there
 *   steers the model into one tool-only step. Whether an answer gets candidates
 *   is therefore a property of the turn, not of how eager the wording happens to
 *   be — which also keeps it working under a preset that replaces the whole
 *   system prompt, leaving no room for a guidance section of its own.
 *
 * @module dsh-desktop-plus/suggest-replies
 */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { SUGGEST_REPLIES_HOOK, SUGGEST_REPLIES_PROJECTION, SUGGEST_REPLIES_TOOL } from './names.js'

/**
 * Fewest candidates that make a row worth showing.
 *
 * One option is not a choice, and the closing row alone is not worth the space,
 * so a set below this floor never reaches the browser. A deployment that caps
 * `maxOptions` at one keeps its single row, because there the cap is the point.
 * @param {number} [maxOptions] - the deployment's cap.
 * @returns {number} the floor, 1 or 2.
 */
export function suggestionsFloor(maxOptions) {
  const cap = Number.isFinite(maxOptions) ? Math.max(1, Math.trunc(maxOptions)) : 3
  return Math.min(2, cap)
}

/** Hard ceiling on candidates per call; the browser half reserves this many shortcuts. */
export const MAX_SUGGESTIONS = 5

/**
 * Most offers one Session keeps. Older offers fall off the front so a very long
 * Session cannot grow its checkpoint without bound; the browser half only ever
 * shows a set under a turn that is still in the log anyway.
 */
export const MAX_OFFERS = 200

/** Most in-flight tool calls remembered for the PTC turn lookup. */
const MAX_OPEN_CALLS = 64

/** Longest accepted candidate text, in characters. */
const MAX_TEXT = 200

/** Longest accepted second line, in characters. */
const MAX_DESCRIPTION = 60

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
 * @param {unknown} input - the call arguments (`{options}`).
 * @param {number} [limit] - most candidates to keep; defaults to {@link MAX_SUGGESTIONS}.
 * @returns {{text: string, description: string, recommended: boolean}[]} the candidates.
 */
export function normalizeSuggestions(input, limit = MAX_SUGGESTIONS) {
  const cap = Math.min(MAX_SUGGESTIONS, Math.max(1, Math.trunc(Number.isFinite(limit) ? limit : MAX_SUGGESTIONS)))
  const raw = Array.isArray(input?.options) ? input.options : []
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
 * A PTC sub-dispatch is logged without a turn of its own, so the parent call's
 * turn — remembered while that call is still in flight — is the only way to file
 * its candidates under the turn whose answer they answer.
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
 * Retraction is the user taking a message back, so an answer that is no longer
 * in the conversation cannot go on standing as a choice: the set returns to
 * un-answered and the browser half offers its candidates again. Nothing is
 * deleted — the rows, the text and the fact that it was once answered are still
 * in the log.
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
 * The choice is derived, never written back: a click sends the candidate's text
 * as an ordinary message, so the message that reuses one of the candidates
 * exactly is the click. Three shapes exist, in this order:
 *
 * - the open (newest, unanswered) set contains that text — it was answered with
 *   that candidate, and the set is settled with the choice marked;
 * - an older set contains it — the user came back for a candidate they passed
 *   over earlier, so that set gains its choice while the open set settles
 *   un-chosen, because this message answered the newer offer in its own words;
 * - nobody offered that text — the open set settles un-chosen: a message written
 *   in the user's own words answers an offer just as definitively as a click,
 *   and guessing which candidate was meant would be worse than saying nothing.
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
  // The open set did not offer this sentence; an earlier one may have.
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
 * candidate taken back can be picked again. Offers are never
 * dropped because the conversation moved on — the browser half shows them as the
 * record they are. Events that concern us leave the state reference untouched, so
 * the registry's `Object.is` gate does no work.
 *
 * @param {{insertOnly: boolean}} config - the browser behaviour carried with each offer, so the client half needs no Host round trip.
 * @returns {object} the projection definition handed to `ctx.sessionProjections.register`.
 */
export function createSuggestRepliesProjection(config) {
  const insertOnly = config?.insertOnly === true
  // A one-option set is not a choice; the browser half never shows one, whatever
  // an older build or a hand-made call managed to log.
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
      // A replacement hides a tail of the surface: whatever it hides is no longer
      // part of the conversation, so the answers it shadowed stop counting.
      const shadowed = replacedRange(event)
      if (shadowed !== null) return revertShadowed(state, shadowed)
      switch (event?.type) {
        case 'turn/start':
          // A call left open across a turn boundary never answers; its turn is
          // no longer worth remembering.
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

/** What a candidate has to be, now that the hook — not the wording — decides when. */
const QUALITY_RULES = [
  '每条 text 都会原样作为一条用户消息发送，所以要写成自洽的短句（例如「按方案 A 来」「先别改，把数据发我看看」），不要写半句话，也不要复述你已经说过的内容。',
  '几条候选必须真的不同：同一个意思换个说法只算一条。',
  'description 是候选下面那行说明，用来讲清代价、前提或结果，让用户只读这一行就能选；可以省略。',
  '这一步只调用本工具：不要重写回答正文，不要调用其他工具，也不要解释自己正在给候选。',
  '需要用户提供信息、且要拿到结构化的答复时，仍用 ask_user_question；本工具只提供「一句话就能回」的选项。',
]

/**
 * What the model reads about the shape of a call.
 *
 * `agent/turn-stopping` decides *when* a call happens, so this text never
 * argues about whether one is worth making: a sentence a model can read as
 * permission to skip ("纯事实回答不用给") is exactly how the previous wording
 * produced no candidates at all. It states the contract of a call instead.
 * @param {number} cap - most candidates one call may offer.
 * @param {number} floor - fewest candidates that make a row worth showing.
 * @returns {string} the tool description.
 */
function describeTool(cap, floor) {
  const limit = floor > 1 ? '最多 ' + cap + ' 条，至少 ' + floor + ' 条。' : '最多 ' + cap + ' 条。'
  return [
    '给用户几条「点一下就发」的候选回复，省掉他们打字。',
    ...QUALITY_RULES,
    limit,
  ].join('')
}

/**
 * The steering notice the hook commits once an answer is finished.
 *
 * It is deliberately narrow: the answer is already on screen, so the only thing
 * left for this step is the call itself. A model that also rewrites the answer
 * would show the user the same text twice.
 * @param {number} cap - most candidates one call may offer.
 * @param {number} floor - fewest candidates that make a row worth showing.
 * @returns {string} the notice text.
 */
function hookPrompt(cap, floor) {
  const count = floor > 1 ? '2 到 ' + cap : '1'
  return '你刚才的回答已经发给用户了。现在请调用 ' + SUGGEST_REPLIES_TOOL + ' 给出 ' + count + ' 条候选回复：'
    + '按你判断的用户下一步来写（确认执行、换一种做法、暂不处理、补充信息等），每条都是能单独发出去的完整短句。'
    + '这一步只调用这个工具，不要重写正文，也不要解释你在做什么。'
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

/**
 * Mount the candidate-reply tool and its projection.
 *
 * Both halves stay optional: a profile without the projection service or the
 * tool registry still loads this bundle, it simply gets neither.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {{enabled?: boolean, maxOptions?: number, insertOnly?: boolean}} options - resolved config.
 * @param {{warn?: (message: string) => void}} [logger] - logger for refused registrations.
 * @returns {() => void} the disposal of everything mounted here.
 */
export function installSuggestReplies(ctx, options, logger) {
  const disposers = []
  const warn = message => logger?.warn?.('dsh-desktop-plus: ' + message)
  // The switch removes every half — tool, projection and hook — so the model
  // never sees the tool and the turn-stopping boundary stays untouched.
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
          required: true,
          description: '1 到 ' + cap + ' 条候选回复，按你认为的用户偏好排序。',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              text: {
                type: 'string',
                required: true,
                description: '会原样发送给用户这句话就是它；一句完整、自洽的话，不要超过 40 字。',
              },
              description: {
                type: 'string',
                description: '候选下面那行说明：代价、前提或结果，一句话。省略则不显示第二行。',
              },
              recommended: {
                type: 'boolean',
                description: '你更建议哪一条；最多标一条。',
              },
            },
          },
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
        // A subagent's Session is not the surface the rows belong to.
        const origin = exec?.agent?.session?.origin
        if (origin === 'subagent') {
          throw new Error('suggest_replies 只在用户正在看的会话里使用；子代理不要调用它。')
        }
        const normalized = normalizeSuggestions(args, cap)
        if (normalized.length === 0) {
          throw new Error('suggest_replies 至少需要一条非空的 options[].text。')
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

  // The trigger lives in a hook, not in the tool description: an answer that has
  // just finished owes the user one more step, and `agent/turn-stopping` is the
  // last point at which that step can still be added. Steering here is what makes
  // candidates a property of the turn instead of a reading of the wording — and
  // it survives a preset that replaces the whole system prompt, which is exactly
  // what the description-only approach could not do.
  const guided = new WeakMap()
  const stopHook = ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
    if (signal?.aborted === true) return
    // A subagent's answer has no composer above it to put rows in.
    if (agent?.session?.origin === 'subagent') return
    // One steering per turn: the step it adds settles the answer, and steering
    // again on that step's own boundary would keep the turn open forever.
    if (guided.get(agent) === turn) return
    guided.set(agent, turn)
    try {
      agent.steer(createUserMessage({
        content: [{ type: 'text', text: hookPrompt(cap, floor) }],
        source: { kind: SUGGEST_REPLIES_HOOK, form: 'notice', summary: '提供候选回复' },
      }))
    } catch (error) {
      // A driver that already went idle refuses the write; the answer then simply
      // arrives without candidates rather than failing the turn.
      warn('cannot steer the candidate-reply step: ' + messageOf(error))
    }
  })
  disposers.push(stopHook)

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
