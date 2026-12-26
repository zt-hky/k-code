import {
  OMP_DEFAULT_COMPACTION_POLICY,
  clampOmpThresholdPercent,
  formatOmpTokens,
  matchOmpModelThreshold,
  ompFixedEntry,
  ompGlobalPercentWrites,
  ompGlobalTokensWrites,
  ompPercentEntry,
  resolveOmpThreshold,
  withOmpModelThreshold,
  type OmpCompactionPolicy,
  type OmpResolvedThreshold,
  type OmpSettingWrite,
} from "@t3tools/client-runtime/ompCompaction";
import type { OmpModel } from "@t3tools/contracts/ompControl";
import { T, useGT } from "gt-react";
import { ChevronRightIcon, GlobeIcon, PencilRulerIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Skeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { OmpCompactThread } from "./OmpCompactNow";
import { CompactIconButton, CompactRow } from "./OmpCompactParts";
import { OmpThresholdSlider, type OmpThresholdChange } from "./OmpThresholdSlider";
import type { OmpSettingsState } from "./useOmpSettings";

const MODEL_PAGE = 40;
type Scope = "all" | "per-model";
type GlobalMode = "default" | "percent" | "tokens";

/** One line saying where compaction fires, such as "Compacts at 300k · 30%". */
export function useDescribeTrigger(): (resolved: OmpResolvedThreshold) => string {
  const gt = useGT();
  return (resolved) => {
    if (resolved.source === "off") return gt`Auto-compact off`;
    if (resolved.tokens === null) return gt`Compacts at the model's default point`;
    const tokens = formatOmpTokens(resolved.tokens);
    return resolved.percent === null
      ? gt`Compacts at ${{ tokens }}`
      : gt`Compacts at ${{ tokens }} · ${{ percent: Math.round(resolved.percent) }}%`;
  };
}

function TriggerLine(props: { readonly resolved: OmpResolvedThreshold }) {
  const { resolved } = props;
  const gt = useGT();
  const describeTrigger = useDescribeTrigger();
  const Icon = resolved.source === "model" ? PencilRulerIcon : GlobeIcon;
  const note = {
    off: gt`Auto-compact is off.`,
    model: gt`Set for this model.`,
    "global-tokens": gt`A fixed token limit from All models; it wins over the percentage.`,
    "global-percent": gt`A share of the window from All models.`,
    default: gt`omp's default: the window less its reserve, at most 690k.`,
  }[resolved.source];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="inline-flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums" />
        }
      >
        <Icon className="size-3.5" aria-hidden />
        {describeTrigger(resolved)}
      </TooltipTrigger>
      <TooltipPopup>{note}</TooltipPopup>
    </Tooltip>
  );
}

function modelWindow(model: OmpModel, thread: OmpCompactThread | null): number | null {
  if (thread?.model === model.selector && thread.usage?.maxTokens != null) {
    return thread.usage.maxTokens > 0 ? thread.usage.maxTokens : model.contextWindow;
  }
  return model.contextWindow !== null && model.contextWindow > 0 ? model.contextWindow : null;
}

function ModelRow(props: {
  readonly model: OmpModel;
  readonly policy: OmpCompactionPolicy;
  readonly thread: OmpCompactThread | null;
  readonly current: boolean;
  readonly onWrite: (key: string, entry: number | string | null) => void;
}) {
  const { model, policy, thread } = props;
  const gt = useGT();
  const window = modelWindow(model, thread);
  const resolved = resolveOmpThreshold(policy, { selector: model.selector, contextWindow: window });
  const match = matchOmpModelThreshold(policy.modelThresholds, model.selector);
  const exact = match?.key === model.selector;
  const unit = match !== undefined && match.threshold.thresholdPercent > 0 ? "percent" : "tokens";
  const onCommit = (change: OmpThresholdChange) =>
    props.onWrite(
      model.selector,
      change.unit === "percent" ? ompPercentEntry(change.percent) : ompFixedEntry(change.tokens),
    );
  return (
    <div className="rounded-lg border border-input">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:py-3">
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-panel-open:rotate-90 motion-reduce:transition-none"
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm">
              <span className="truncate">{model.name}</span>
              {props.current ? (
                <span className="rounded bg-primary/10 px-1.5 text-primary text-2xs">
                  <T>This thread</T>
                </span>
              ) : null}
            </span>
            <span className="block truncate text-muted-foreground text-xs">
              {window === null
                ? model.providerId
                : gt`${{ provider: model.providerId }} · ${{ tokens: formatOmpTokens(window) }} window`}
            </span>
          </span>
          {match !== undefined && !exact ? (
            <span className="shrink-0 text-muted-foreground text-xs">{match.key}</span>
          ) : null}
          <span
            className={cn(
              "shrink-0 text-xs tabular-nums",
              exact ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {resolved.tokens === null ? "–" : formatOmpTokens(resolved.tokens)}
          </span>
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <div className="flex flex-col gap-2 px-2.5 pb-2.5">
            <OmpThresholdSlider
              label={gt`${{ name: model.name }} compaction point`}
              window={window}
              used={thread?.model === model.selector ? (thread.usage?.usedTokens ?? null) : null}
              value={resolved.tokens}
              unit={unit}
              disabled={!policy.enabled}
              onCommit={onCommit}
            />
            <div className="flex items-center justify-between gap-2">
              <TriggerLine resolved={resolved} />
              {exact ? (
                <CompactIconButton
                  label={gt`Use the default`}
                  onClick={() => props.onWrite(model.selector, null)}
                >
                  <RotateCcwIcon className="size-4" />
                </CompactIconButton>
              ) : null}
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </div>
  );
}

function PerModel(props: {
  readonly models: ReadonlyArray<OmpModel> | null;
  readonly modelsError: string | null;
  readonly reloadModels: () => void;
  readonly policy: OmpCompactionPolicy;
  readonly thread: OmpCompactThread | null;
  readonly onWriteEntry: (key: string, entry: number | string | null) => void;
  readonly onEnabled: (enabled: boolean) => void;
}) {
  const { models, policy, thread } = props;
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(MODEL_PAGE);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rank = (model: OmpModel) =>
    model.selector === thread?.model
      ? 0
      : Object.hasOwn(policy.modelThresholds, model.selector)
        ? 1
        : 2;
  const visible =
    models === null
      ? []
      : models
          .filter((model) =>
            words.every((word) => `${model.selector} ${model.name}`.toLowerCase().includes(word)),
          )
          .toSorted((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  return (
    <div className="flex flex-col gap-3">
      <CompactRow
        label={gt`Use per-model points`}
        info={gt`When off, every model follows All models and the entries below are kept but ignored.`}
      >
        <Switch
          checked={policy.modelThresholdsEnabled}
          onCheckedChange={props.onEnabled}
          aria-label={gt`Use per-model points`}
        />
      </CompactRow>
      <Input
        size="compact"
        type="search"
        aria-label={gt`Search models`}
        placeholder={gt`Search models`}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setLimit(MODEL_PAGE);
        }}
      />
      {models === null ? (
        props.modelsError === null ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-12" shape="card" />
            <Skeleton className="h-12" shape="card" />
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-error-foreground text-sm">
            <span>{props.modelsError}</span>
            <Button size="sm" variant="outline" onClick={props.reloadModels}>
              <T>Retry</T>
            </Button>
          </div>
        )
      ) : visible.length === 0 ? (
        <p className="py-4 text-center text-muted-foreground text-sm">
          <T>No models match.</T>
        </p>
      ) : (
        <div
          className={cn("flex flex-col gap-1.5", !policy.modelThresholdsEnabled && "opacity-60")}
        >
          {visible.slice(0, limit).map((model) => (
            <ModelRow
              key={model.selector}
              model={model}
              policy={policy}
              thread={thread}
              current={model.selector === thread?.model}
              onWrite={props.onWriteEntry}
            />
          ))}
          {visible.length > limit ? (
            <Button variant="ghost" size="sm" onClick={() => setLimit(limit + MODEL_PAGE)}>
              <T>Show more</T>
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}

function AllModels(props: {
  readonly models: ReadonlyArray<OmpModel> | null;
  readonly policy: OmpCompactionPolicy;
  readonly thread: OmpCompactThread | null;
  readonly onWrites: (writes: ReadonlyArray<OmpSettingWrite>) => void;
}) {
  const { models, policy, thread } = props;
  const gt = useGT();
  const [previewSelector, setPreviewSelector] = useState<string | null>(null);
  const selector = previewSelector ?? thread?.model ?? models?.[0]?.selector ?? null;
  const preview = models?.find((model) => model.selector === selector) ?? null;
  const window =
    preview !== null
      ? modelWindow(preview, thread)
      : thread?.usage?.maxTokens != null && thread.usage.maxTokens > 0
        ? thread.usage.maxTokens
        : null;
  // The global settings alone, so the bar shows what All models sets.
  const globalOnly: OmpCompactionPolicy = { ...policy, modelThresholds: {} };
  const resolved = resolveOmpThreshold(globalOnly, {
    selector: selector ?? "none/none",
    contextWindow: window,
  });
  const mode: GlobalMode =
    policy.thresholdTokens > 0 ? "tokens" : policy.thresholdPercent > 0 ? "percent" : "default";
  const overriddenBy =
    selector !== null && policy.modelThresholdsEnabled
      ? matchOmpModelThreshold(policy.modelThresholds, selector)?.key
      : undefined;
  const onCommit = (change: OmpThresholdChange) =>
    props.onWrites(
      change.unit === "percent"
        ? ompGlobalPercentWrites(change.percent)
        : ompGlobalTokensWrites(change.tokens),
    );
  const onMode = (next: GlobalMode) => {
    if (next === mode) return;
    if (next === "default") {
      props.onWrites([
        { key: "compaction.thresholdPercent", value: undefined },
        { key: "compaction.thresholdTokens", value: undefined },
      ]);
    } else if (next === "percent") {
      props.onWrites(ompGlobalPercentWrites(clampOmpThresholdPercent(resolved.percent ?? 80)));
    } else {
      props.onWrites(ompGlobalTokensWrites(resolved.tokens ?? 300_000));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <ToggleGroup
          value={[mode]}
          onValueChange={(next) => {
            const picked = next[0];
            if (picked === "default" || picked === "percent" || picked === "tokens") onMode(picked);
          }}
          aria-label={gt`How the point is set`}
        >
          <Toggle value="default" aria-label={gt`omp's default`}>
            <T>Default</T>
          </Toggle>
          <Toggle value="percent">
            <T>Percent</T>
          </Toggle>
          <Toggle value="tokens">
            <T>Tokens</T>
          </Toggle>
        </ToggleGroup>
        {models !== null && models.length > 0 ? (
          <Select
            value={selector ?? ""}
            onValueChange={(value) => {
              if (typeof value === "string") setPreviewSelector(value);
            }}
          >
            <SelectTrigger aria-label={gt`Preview on model`} className="w-44 max-w-full" size="sm">
              <SelectValue>{preview?.name ?? gt`Model`}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {models.map((model) => (
                <SelectItem key={model.selector} value={model.selector}>
                  {model.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        ) : null}
      </div>
      <OmpThresholdSlider
        label={gt`Compaction point`}
        window={window}
        used={
          selector !== null && thread?.model === selector
            ? (thread.usage?.usedTokens ?? null)
            : null
        }
        value={resolved.tokens}
        unit={mode === "tokens" ? "tokens" : "percent"}
        disabled={!policy.enabled}
        onCommit={onCommit}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TriggerLine resolved={resolved} />
        {overriddenBy === undefined ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="inline-flex items-center gap-1 text-warning-foreground text-xs" />
              }
            >
              <PencilRulerIcon className="size-3.5" aria-hidden />
              {gt`Overridden by ${{ key: overriddenBy }}`}
            </TooltipTrigger>
            <TooltipPopup>
              <T>This model has its own point under Per model, which wins over All models.</T>
            </TooltipPopup>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

export function OmpAutoCompact(props: {
  readonly settings: OmpSettingsState;
  readonly policy: OmpCompactionPolicy | null;
  readonly models: ReadonlyArray<OmpModel> | null;
  readonly modelsError: string | null;
  readonly reloadModels: () => void;
  readonly thread: OmpCompactThread | null;
}) {
  const { settings } = props;
  const gt = useGT();
  const [scope, setScope] = useState<Scope>("all");
  const policy = props.policy ?? OMP_DEFAULT_COMPACTION_POLICY;

  const writeAll = async (writes: ReadonlyArray<OmpSettingWrite>) => {
    for (const write of writes) {
      if (!(await settings.set(write.key, write.value))) return;
    }
  };

  if (props.policy === null) {
    return settings.error === null ? (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9" shape="card" />
        <Skeleton className="h-24" shape="card" />
      </div>
    ) : (
      <div className="flex items-center justify-between gap-2 text-error-foreground text-sm">
        <span>{settings.error}</span>
        <Button size="sm" variant="outline" onClick={() => void settings.reload()}>
          <T>Retry</T>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <CompactRow
        label={gt`Auto-compact`}
        info={gt`Compacts the conversation on its own when the context reaches the point you set.`}
      >
        <Switch
          checked={policy.enabled}
          onCheckedChange={(checked) => void settings.set("compaction.enabled", checked)}
          aria-label={gt`Auto-compact`}
        />
      </CompactRow>
      <div className={cn("flex flex-col gap-3", !policy.enabled && "opacity-60")}>
        <ToggleGroup
          value={[scope]}
          onValueChange={(next) => {
            const picked = next[0];
            if (picked === "all" || picked === "per-model") setScope(picked);
          }}
          aria-label={gt`Applies to`}
        >
          <Toggle value="all">
            <GlobeIcon className="size-3.5" aria-hidden />
            <T>All models</T>
          </Toggle>
          <Toggle value="per-model">
            <PencilRulerIcon className="size-3.5" aria-hidden />
            <T>Per model</T>
          </Toggle>
        </ToggleGroup>
        {scope === "all" ? (
          <AllModels
            models={props.models}
            policy={policy}
            thread={props.thread}
            onWrites={(writes) => void writeAll(writes)}
          />
        ) : (
          <PerModel
            models={props.models}
            modelsError={props.modelsError}
            reloadModels={props.reloadModels}
            policy={policy}
            thread={props.thread}
            onWriteEntry={(key, entry) =>
              void settings.set(
                "compaction.modelThresholds",
                withOmpModelThreshold(policy.modelThresholds, key, entry),
              )
            }
            onEnabled={(enabled) => void settings.set("compaction.modelThresholdsEnabled", enabled)}
          />
        )}
      </div>
    </div>
  );
}
