import type { CcSummary } from "../types";
import { formatCount } from "../lib/format";
import {
  clockTime,
  countdown,
  DAY_MS,
  extraUsageWarning,
  formatTokens,
  formatUsd,
  planLabel,
  share,
  sumCost,
} from "../lib/usage";
import { Chip } from "./Chip";
import { Meter } from "./Meter";

/**
 * The current 5-hour block, the last 7 days and the last 30 days. The block is measured in plan credits when
 * Claude Code's own weights were found and a plan is chosen in Settings, else against your own dollar limit.
 */
export function PlanSummary({ cc, now, compact = false }: { cc: CcSummary; now: number; compact?: boolean }) {
  // The Claude Code page gives the reset as a clock time; the cards count down.
  const { settings } = cc;
  const block = cc.currentBlock;
  const budget = cc.credits.blockBudget;
  const byCredits = budget !== null && budget > 0;
  const blockShare = block ? (byCredits ? share(block.credits, budget) : share(block.costUsd, settings.blockLimitUsd)) : null;
  const weekShare = share(cc.week.costUsd, settings.weekLimitUsd);
  const month = sumCost(cc.hourly, now - 30 * DAY_MS);
  const extra = extraUsageWarning(cc.extraUsage);

  return (
    <div className={compact ? "items compact" : "items columns"}>
      <div className="item">
        <div className="item-head">
          <span>5-hour block</span>
          {block ? (
            compact ? (
              <span className="meta" title={`Resets at ${clockTime(block.endMs)}`}>
                resets in {countdown(block.endMs, now)}
              </span>
            ) : (
              <span className="meta" title={`In ${countdown(block.endMs, now)}`}>
                resets at {clockTime(block.endMs)}
              </span>
            )
          ) : (
            <span className="meta">no block running</span>
          )}
        </div>
        {block ? (
          <>
            {byCredits ? (
              <div className="figure" title="Estimated from the credit weights Claude Code keeps in ~/.claude.json">
                {Math.round((block.credits / budget) * 100)}%
                <span className="of"> of {planLabel(cc.credits.tier ?? "")} credits</span>
              </div>
            ) : (
              <div className="figure">
                {formatUsd(block.costUsd)}
                {settings.blockLimitUsd ? <span className="of"> of {formatUsd(settings.blockLimitUsd)}</span> : null}
              </div>
            )}
            {blockShare !== null && <Meter value={blockShare} label="Share of the 5-hour block used" />}
            {!compact && (
              <div className="meta detail">
                {byCredits && (
                  <>
                    {formatCount(Math.round(block.credits))} of {formatCount(budget)} credits ·{" "}
                    {formatUsd(block.costUsd)} at API prices
                    <br />
                  </>
                )}
                {formatTokens(block.tokens)} tokens · {formatCount(block.messages)} responses
                {byCredits && block.uncredited > 0 && <> · {formatCount(block.uncredited)} not weighted</>}
              </div>
            )}
            {compact && byCredits && block.uncredited > 0 && (
              <div className="meta detail" title="Responses from models Claude Code lists no weight for">
                {formatCount(block.uncredited)} not weighted, so this reads low
              </div>
            )}
          </>
        ) : (
          !compact &&
          cc.lastBlock && (
            <p className="meta detail">
              Last block ended {clockTime(cc.lastBlock.endMs)}: {formatUsd(cc.lastBlock.costUsd)}.
            </p>
          )
        )}
        {extra && (
          <div className="extra-usage" title={extra.detail}>
            <Chip tone="warning" symbol="!">
              {extra.label}
            </Chip>
            {!compact && <span className="meta">As Claude Code last recorded it. Work is likely to stop when a 5-hour block runs out.</span>}
          </div>
        )}
      </div>

      <div className="item">
        <div className="item-head">
          <span>Last 7 days</span>
          <span className="meta optional">{formatCount(cc.week.messages)} responses</span>
        </div>
        <div className="figure">
          {formatUsd(cc.week.costUsd)}
          {settings.weekLimitUsd ? <span className="of"> of {formatUsd(settings.weekLimitUsd)}</span> : null}
        </div>
        {weekShare !== null && <Meter value={weekShare} label="Share of the weekly allowance used" />}
        {!compact && weekShare !== null && <div className="meta detail">Your own estimate, set in Settings</div>}
      </div>

      {!compact && (
        <div className="item">
          <div className="item-head">
            <span>Last 30 days</span>
            <span className="meta">at API prices</span>
          </div>
          <div className="figure">{formatUsd(month)}</div>
          {settings.planPriceUsd ? (
            <div className="meta detail">
              {(month / settings.planPriceUsd).toFixed(1)} times the {formatUsd(settings.planPriceUsd)} a month you pay
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
