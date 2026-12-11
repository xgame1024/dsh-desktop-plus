/**
 * The names this bundle wears, and the configuration schema it validates.
 *
 * Names first: the two halves of the package disagree about what they can
 * import — the Web client half is a plain-JS factory the browser's module loader
 * evaluates with its own `require()`, so it repeats the route prefix and the
 * request header as literals under a comment that names this file — while
 * everything the Host half says about itself comes from here.
 *
 * Retraction rows are persisted in session logs. New rows use
 * {@link RETRACTION_MESSAGE_PREFIX}; earlier builds used
 * {@link LEGACY_RETRACTION_MESSAGE_PREFIXES}, which stay readable so old sessions
 * keep their hidden rows.
 *
 * Then the schema: live-session deletion is a switch and it defaults to ON, which
 * keeps every session deletable — this Harness keeps an agent for every session it
 * has opened since launch, so a stricter default would hold a live session until
 * the app restarts. The recorded trade, a deleted live row that can reappear until
 * that restart, is stated in the switch's own description and in the README's
 * known limitations. Retracting a conversation message keeps every stored record
 * in place, so it ships without a destructive switch; a candidate reply is the
 * same, being only a shortcut for text the user sends themselves.
 * @module dsh-desktop-plus/config
 */

import z from '@deepseek-ai/schemastery'

/** npm package name, which is also the client module-graph row id. */
export const PACKAGE_NAME = 'dsh-desktop-plus'

/** Loader row id: what the bundle patch inserts, and what config overrides address. */
export const ROW_ID = 'dsh-desktop-plus'

/** Path prefix every HTTP route is mounted under. */
export const ROUTE_PREFIX = '/dsh-desktop-plus'

/** Header the browser half sends on mutating requests: it is a custom header, so browsers reserve it for same-origin code. */
export const REQUEST_HEADER = 'x-dsh-desktop-plus'

/** Message id prefix for new retraction replacements. */
export const RETRACTION_MESSAGE_PREFIX = 'dsh-desktop-plus-retract-'

/** Prefixes written by earlier builds; read-only compatibility for old logs. */
export const LEGACY_RETRACTION_MESSAGE_PREFIXES = ['editor-pro-retract-']

/** Model-facing name of the candidate-reply tool. */
export const SUGGEST_REPLIES_TOOL = 'suggest_replies'

/**
 * Session-projection key that carries the offered candidates to the browser
 * half. Prefixed with the package name: projection keys share one global map.
 */
export const SUGGEST_REPLIES_PROJECTION = 'desktopPlusSuggestReplies'

/** Candidate replies an agent may offer at the end of one answer. */
const SuggestRepliesConfig = z.object({
  enabled: z
    .boolean()
    .default(true)
    .description(
      'Offer the suggest_replies tool and the candidate rows above the composer. Off removes both: the tool is not registered, so the model never sees it, and nothing renders.',
    ),
  maxOptions: z
    .number()
    .default(3)
    .description(
      'Most candidates one call may offer (1-5). Three leaves room for the closing row without crowding the conversation; the browser half reserves one shortcut per slot, so this is also the highest number key that has a shortcut.',
    ),
  insertOnly: z
    .boolean()
    .default(false)
    .description(
      'Write a clicked candidate into the draft instead of sending it. On by default only for cautious setups: the point of the rows is one click, one message.',
    ),
  guide: z
    .object({
      enabled: z
        .boolean()
        .default(true)
        .description(
          'Carry the trigger as one runtime-context line, so the model decides per turn whether to offer candidates. Off keeps the tool and drops that line: a deployment that wants candidates only when the conversation asks for them. Under a complete preset section this line is also the only place the model learns the tool exists.',
        ),
      file: z
        .string()
        .default('')
        .description(
          'Absolute path of the guide text; empty uses the bundled prompts/suggest-replies.md, which is one sentence. The file is re-read when its fingerprint changes, and one edit invalidates the prompt cache from that point exactly once.',
        ),
      maxBytes: z
        .number()
        .default(8192)
        .description(
          'Byte cap for the guide file (512-65536). The text is prompt, paid on every step, so an accidentally huge file is cut at this budget instead of in the cache.',
        ),
    })
    .default({})
    .description('Where the when-to-offer-candidates line comes from.'),
}).description('Candidate replies the agent offers at the end of an answer.')

/** Every brand-new session starts on this permission preset. */
const SetAutoApprovalConfig = z
  .object({
    enabled: z
      .boolean()
      .default(true)
      .description(
        'Switch every blank session to `preset` the moment it is created, reused or activated as a draft. A preset a human picks for a blank session always wins from then on: the plugin never puts one back, because a picker click and its own write are the same permission event.',
      ),
    preset: z
      .string()
      .default('auto')
      .description(
        'Preset a blank session is put on. `auto` is the experimental Auto-review mode: it needs the @deepseek-ai/dsh-experimental-auto-review bundle in the same profile, and without it the switch retries and then gives up with one log line instead of changing anything.',
      ),
    includeSubagents: z
      .boolean()
      .default(false)
      .description(
        'Also apply the preset to subagent child sessions. Off by default: an in-process child keeps a fixed `never` approval policy, so changing it fights the design that created it.',
      ),
    retryDelayMs: z
      .number()
      .default(300)
      .description('Wait between attempts while the preset is not selectable yet, in milliseconds.'),
    retryCount: z
      .number()
      .default(10)
      .description(
        'Attempts before the switch is dropped for that session. The preset table and the preset service both finish loading after this bundle, so a few retries are normal at startup; the last attempt logs the reason.',
      ),
    dryRun: z
      .boolean()
      .default(false)
      .description('Log the sessions that would be switched and change nothing. Useful before turning the switch on in an unfamiliar profile.'),
    traceFile: z
      .string()
      .default('')
      .description(
        'Absolute path of a JSONL file that receives one line per decision and per switch. Empty writes nothing; a write failure is ignored and never affects the permission result.',
      ),
  })
  .description('Blank-session preset: what a brand-new session starts on.')

/** Plugin configuration schema. */
export const Config = z.object({
  allowLiveSessionDelete: z
    .boolean()
    .default(true)
    .description(
      'Allow deleting a session whose agent is still live in this Host process. On by default because this Harness keeps an agent for every session it has opened since launch: the Remote session controller drops the AgentHandle whose dispose would release it, so a session stays "live" long after its tab is closed, and refusing those would make deletion impossible until the app restarts. The trade: because that agent outlives the log, the deleted row can reappear — with nothing behind it — until the app restarts. Set it to false to refuse such sessions instead and delete only after a restart.',
    ),
  suggestReplies: SuggestRepliesConfig,
  setAutoApproval: SetAutoApprovalConfig,
  /** Deprecated alias: the same switch under the name 0.4.x shipped with. */
  autoReview: SetAutoApprovalConfig,
})

/**
 * Normalize one raw Loader config into the detached options this bundle uses.
 * @param {object} config - the row's config as validated by {@link Config}.
 * @returns {{routePath: string, allowLiveSessionDelete: boolean, suggestReplies: {enabled: boolean, maxOptions: number, insertOnly: boolean, guide: {enabled: boolean, file: string, maxBytes: number}}, setAutoApproval: {enabled: boolean, preset: string, includeSubagents: boolean, retryDelayMs: number, retryCount: number, dryRun: boolean, traceFile: string}}} resolved options.
 */
export function resolveOptions(config) {
  const raw = config?.suggestReplies ?? {}
  const maxOptions = Number.isFinite(raw.maxOptions) ? Math.trunc(raw.maxOptions) : 3
  const rawPreset = config?.setAutoApproval ?? config?.autoReview ?? {}
  const preset = typeof rawPreset.preset === 'string' && rawPreset.preset !== '' ? rawPreset.preset : 'auto'
  return {
    routePath: ROUTE_PREFIX,
    allowLiveSessionDelete: config?.allowLiveSessionDelete === true,
    suggestReplies: {
      enabled: raw.enabled !== false,
      maxOptions: Math.min(5, Math.max(1, maxOptions)),
      insertOnly: raw.insertOnly === true,
      guide: {
        enabled: raw.guide?.enabled !== false,
        file: typeof raw.guide?.file === 'string' ? raw.guide.file : '',
        maxBytes: Number.isFinite(raw.guide?.maxBytes) ? Math.min(65536, Math.max(512, Math.trunc(raw.guide.maxBytes))) : 8192,
      },
    },
    setAutoApproval: {
      enabled: rawPreset.enabled !== false,
      preset,
      includeSubagents: rawPreset.includeSubagents === true,
      retryDelayMs: Number.isFinite(rawPreset.retryDelayMs) ? Math.max(10, Math.trunc(rawPreset.retryDelayMs)) : 300,
      retryCount: Number.isFinite(rawPreset.retryCount) ? Math.min(60, Math.max(0, Math.trunc(rawPreset.retryCount))) : 10,
      dryRun: rawPreset.dryRun === true,
      traceFile: typeof rawPreset.traceFile === 'string' ? rawPreset.traceFile : '',
    },
  }
}
