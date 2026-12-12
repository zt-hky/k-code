import {
  ClipboardListIcon,
  GaugeIcon,
  HistoryIcon,
  RepeatIcon,
  RotateCcwIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { useGT } from "gt-react";
import { memo } from "react";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuItemDetail,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { ComposerControl, ComposerControlIcon, type ComposerControlSize } from "./ComposerControl";
import { useComposerMenuProps } from "./composerEventScope";
import { loopControlLabel, type LoopState } from "./loopMode.logic";
import { useLoopModeStore } from "./loopModeStore";
import { useComposerMenuState } from "./useComposerMenuState";

/** Off, a run count, or until stopped, as the radio value. */
function loopChoiceValue(loop: LoopState | null) {
  if (loop === null) return "off";
  return loop.remaining === null ? "unlimited" : String(loop.iteration + loop.remaining);
}

function ComposerLoopOptions(props: { threadKey: string; onChosen?: () => void }) {
  const { threadKey, onChosen } = props;
  const gt = useGT();
  const loop = useLoopModeStore((state) => state.loops[threadKey] ?? null);
  return (
    <MenuRadioGroup
      value={loopChoiceValue(loop)}
      onValueChange={(value) => {
        const { arm, disarm } = useLoopModeStore.getState();
        if (value === "off") disarm(threadKey);
        else arm(threadKey, value === "unlimited" ? null : Number(value));
        onChosen?.();
      }}
    >
      <MenuRadioItem value="off">{gt({ context: "loop mode is off" })`Off`}</MenuRadioItem>
      <MenuRadioItem value="3">{gt`3 times`}</MenuRadioItem>
      <MenuRadioItem value="5">{gt`5 times`}</MenuRadioItem>
      <MenuRadioItem value="10">{gt`10 times`}</MenuRadioItem>
      <MenuRadioItem value="unlimited">{gt`Until stopped`}</MenuRadioItem>
    </MenuRadioGroup>
  );
}

/** What the composer's options menu offers; absent entries are unavailable here. */
export interface ComposerOptions {
  readonly threadKey: string;
  readonly plan: { readonly active: boolean; readonly onToggle: () => void } | null;
  readonly onOpenContextWindow: (() => void) | null;
  readonly onResumeSession: (() => void) | null;
  readonly onFreshSession: (() => void) | null;
}

/** The options menu body, shared by its own button and the overflow menu. */
export function ComposerOptionsItems(props: {
  readonly options: ComposerOptions;
  readonly onChosen?: () => void;
}) {
  const { options, onChosen } = props;
  const gt = useGT();
  const loop = useLoopModeStore((state) => state.loops[options.threadKey] ?? null);
  const actions = [
    options.onOpenContextWindow === null
      ? null
      : {
          id: "context",
          icon: GaugeIcon,
          label: gt`Context window`,
          run: options.onOpenContextWindow,
        },
    options.onResumeSession === null
      ? null
      : {
          id: "resume",
          icon: HistoryIcon,
          label: gt`Resume an earlier session`,
          run: options.onResumeSession,
        },
    options.onFreshSession === null
      ? null
      : {
          id: "fresh",
          icon: RotateCcwIcon,
          label: gt`Start a fresh session`,
          run: options.onFreshSession,
        },
  ].filter((action) => action !== null);
  return (
    <>
      {options.plan !== null ? (
        <MenuCheckboxItem
          checked={options.plan.active}
          onCheckedChange={() => {
            options.plan?.onToggle();
            onChosen?.();
          }}
        >
          {gt`Plan mode`}
        </MenuCheckboxItem>
      ) : null}
      <MenuSub>
        <MenuSubTrigger>
          <RepeatIcon />
          {gt`Loop`}
          {loop !== null ? <MenuItemDetail>{loopControlLabel(loop)}</MenuItemDetail> : null}
        </MenuSubTrigger>
        <MenuSubPopup>
          <ComposerLoopOptions threadKey={options.threadKey} {...(onChosen ? { onChosen } : {})} />
        </MenuSubPopup>
      </MenuSub>
      {actions.length > 0 ? <MenuSeparator /> : null}
      {actions.map((action) => (
        <MenuItem
          key={action.id}
          onClick={() => {
            action.run();
            onChosen?.();
          }}
        >
          <action.icon />
          {action.label}
        </MenuItem>
      ))}
    </>
  );
}

/** One button for plan mode, loop and other per-thread options; its label names what is on. */
export const ComposerOptionsControl = memo(function ComposerOptionsControl(props: {
  options: ComposerOptions;
  size?: ComposerControlSize;
  hidden?: boolean;
}) {
  const size = props.size ?? "sm";
  const gt = useGT();
  const composerFloatingLayerProps = useComposerMenuProps();
  const [open, setOpen] = useComposerMenuState(props.hidden);
  const loop = useLoopModeStore((state) => state.loops[props.options.threadKey] ?? null);
  const planActive = props.options.plan?.active === true;
  const activeLabels = [
    ...(planActive ? [gt`Plan`] : []),
    ...(loop !== null ? [loopControlLabel(loop)] : []),
  ];
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <ComposerControl
            size={size}
            className="shrink-0 whitespace-nowrap"
            aria-pressed={activeLabels.length > 0}
          />
        }
      >
        <ComposerControlIcon
          icon={loop !== null ? RepeatIcon : planActive ? ClipboardListIcon : SlidersHorizontalIcon}
          size={size}
        />
        <span data-composer-control-label className="sr-only sm:not-sr-only">
          {activeLabels.length > 0 ? activeLabels.join(" · ") : gt`Modes`}
        </span>
      </MenuTrigger>
      <MenuPopup align="start" {...composerFloatingLayerProps}>
        <ComposerOptionsItems options={props.options} onChosen={() => setOpen(false)} />
      </MenuPopup>
    </Menu>
  );
});
