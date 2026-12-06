/**
 * Configuration schema for the dsh-desktop-plus bundle.
 *
 * The dangerous switch is ON by default, and that is the lesser evil: this
 * Harness keeps an agent for every session it has opened since launch, so
 * refusing live sessions would make deletion impossible until the app restarts.
 * The trade — a deleted live row can reappear until that restart — is stated in
 * the switch's own description and in the README's known limitations.
 * Retracting a conversation message never deletes anything, so it needs no
 * destructive switch; neither does a candidate reply, which is only a shortcut
 * for text the user sends themselves.
 * @module dsh-desktop-plus/config
 */

import z from '@deepseek-ai/schemastery'
import { ROUTE_PREFIX } from './names.js'

/**
 * HTTP path prefix every route is mounted under, re-exported for the Host half.
 * Kept in sync with `lib/client.js` by hand: the browser half of a plain-JS
 * bundle cannot import this module.
 */
export { ROUTE_PREFIX }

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
