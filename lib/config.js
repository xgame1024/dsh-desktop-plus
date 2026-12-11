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
}).description('Candidate replies the agent offers at the end of an answer.')

/** Plugin configuration schema. */
export const Config = z.object({
  allowLiveSessionDelete: z
    .boolean()
    .default(true)
    .description(
      'Allow deleting a session whose agent is still live in this Host process. On by default because this Harness keeps an agent for every session it has opened since launch: the Remote session controller drops the AgentHandle whose dispose would release it, so a session stays "live" long after its tab is closed, and refusing those would make deletion impossible until the app restarts. The trade: because that agent outlives the log, the deleted row can reappear — with nothing behind it — until the app restarts. Set it to false to refuse such sessions instead and delete only after a restart.',
    ),
  suggestReplies: SuggestRepliesConfig,
})

/**
 * Normalize one raw Loader config into the detached options this bundle uses.
 * @param {object} config - the row's config as validated by {@link Config}.
 * @returns {{routePath: string, allowLiveSessionDelete: boolean, suggestReplies: {enabled: boolean, maxOptions: number, insertOnly: boolean}}} resolved options.
 */
export function resolveOptions(config) {
  const raw = config?.suggestReplies ?? {}
  const maxOptions = Number.isFinite(raw.maxOptions) ? Math.trunc(raw.maxOptions) : 3
  return {
    routePath: ROUTE_PREFIX,
    allowLiveSessionDelete: config?.allowLiveSessionDelete === true,
    suggestReplies: {
      enabled: raw.enabled !== false,
      maxOptions: Math.min(5, Math.max(1, maxOptions)),
      insertOnly: raw.insertOnly === true,
    },
  }
}
