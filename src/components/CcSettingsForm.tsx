import { useState } from "react";
import { useApp } from "../store";
import type { CcSettings, CreditInfo } from "../types";
import { formatCount } from "../lib/format";
import { planLabel } from "../lib/usage";

/** Stored as the plan to mean "always use the dollar allowance". Keep in step with cc_service.rs. */
const DOLLARS = "dollars";

function automaticLabel(credits: CreditInfo, hasDollarAllowance: boolean): string {
  const detected = credits.detectedTier;
  if (hasDollarAllowance) return "Automatic: your dollar allowance, as it is set (choose a plan to use credits)";
  if (!detected) return "Automatic: no plan found in Claude Code, so the dollar allowance is used";
  if (!credits.plans.some((p) => p.key === detected))
    return `Automatic: your sign-in's plan (${detected}) isn't listed, so the dollar allowance is used`;
  return `Automatic: ${planLabel(detected)}, from your Claude Code sign-in`;
}

function toText(v: number | null | undefined): string {
  return v ? String(v) : "";
}

function toNumber(s: string): number | null {
  const n = Number(s.trim());
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
}

/** Folder override and your own Max plan estimates. Saved in the local database. */
export function CcSettingsForm() {
  const cc = useApp((s) => s.cc);
  const save = useApp((s) => s.saveCcSettings);
  if (!cc) return <p className="meta">Loading…</p>;
  // Remount when the saved settings change so the fields show them.
  return (
    <Form
      key={JSON.stringify(cc.settings)}
      initial={cc.settings}
      defaultFolder={cc.folder}
      credits={cc.credits}
      save={save}
    />
  );
}

function Form({
  initial,
  defaultFolder,
  credits,
  save,
}: {
  initial: CcSettings;
  defaultFolder: string | null;
  credits: CreditInfo;
  save: (s: CcSettings) => Promise<void>;
}) {
  const [folder, setFolder] = useState(initial.folderOverride ?? "");
  const [block, setBlock] = useState(toText(initial.blockLimitUsd));
  const [week, setWeek] = useState(toText(initial.weekLimitUsd));
  const [plan, setPlan] = useState(toText(initial.planPriceUsd));
  const [tier, setTier] = useState(initial.planTier ?? "");
  // Keep a saved tier in the list even if the table no longer has it.
  const tiers = credits.plans.map((p) => p.key);
  if (initial.planTier && initial.planTier !== DOLLARS && !tiers.includes(initial.planTier)) tiers.push(initial.planTier);
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      await save({
        folderOverride: folder.trim() || null,
        blockLimitUsd: toNumber(block),
        weekLimitUsd: toNumber(week),
        planPriceUsd: toNumber(plan),
        planTier: tier || null,
      });
      setMessage("Saved.");
    } catch (err) {
      setMessage(String(err));
    }
  }

  return (
    <form className="form" onSubmit={(e) => void onSubmit(e)}>
      <label>
        <span>Claude Code folder</span>
        <input
          type="text"
          value={folder}
          placeholder={initial.folderOverride ? "" : (defaultFolder ?? "~/.claude/projects")}
          onChange={(e) => setFolder(e.target.value)}
        />
        <small className="meta">Leave empty for the default. The folder that holds one folder per project.</small>
      </label>
      <label>
        <span>Plan for credit estimates</span>
        <select className="wide" value={tier} onChange={(e) => setTier(e.target.value)}>
          <option value="">{automaticLabel(credits, initial.blockLimitUsd !== null && initial.blockLimitUsd > 0)}</option>
          <option value={DOLLARS}>Dollar allowance below, not credits</option>
          {tiers.map((k) => {
            const plan = credits.plans.find((p) => p.key === k);
            return (
              <option key={k} value={k}>
                {planLabel(k)}
                {plan
                  ? ` (${formatCount(plan.credits)} credits per 5 hours${plan.derived ? ", worked out from the Max plans" : ""})`
                  : " (no longer listed)"}
              </option>
            );
          })}
        </select>
        <small className="meta">
          {credits.found
            ? "Claude Code keeps per-model credit weights and 5-hour budgets in ~/.claude.json. They are undocumented and can change, so they are read live and the dollar allowance is used whenever they are missing."
            : `Claude Code's credit weights weren't found (${credits.note ?? "unknown reason"}), so the dollar allowance below is used.`}
        </small>
      </label>
      <label>
        <span>5-hour block allowance ($ at API prices)</span>
        <input type="number" min="0" step="any" value={block} onChange={(e) => setBlock(e.target.value)} />
      </label>
      <label>
        <span>Weekly allowance ($ at API prices)</span>
        <input type="number" min="0" step="any" value={week} onChange={(e) => setWeek(e.target.value)} />
      </label>
      <label>
        <span>Plan price per month ($)</span>
        <input type="number" min="0" step="any" value={plan} onChange={(e) => setPlan(e.target.value)} />
      </label>
      <p className="meta">
        Anthropic doesn't publish Max plan limits. Note what a block cost when you last hit a limit and use that as
        your allowance.
      </p>
      <div className="row">
        <button type="submit">Save</button>
        {message && <span className="meta">{message}</span>}
      </div>
    </form>
  );
}
