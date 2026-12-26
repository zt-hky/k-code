import type { RuntimeMode } from "@t3tools/contracts/providerPolicy";
import { useGT } from "gt-react";
import { memo, useRef } from "react";
import { EllipsisIcon, SettingsIcon } from "lucide-react";
import {
  Menu,
  MenuPopup,
  MenuSeparator as MenuDivider,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { OmpMenuItems, type OmpMenuTarget, type OmpPanelId } from "../omp/OmpMenu";
import { ComposerControl, ComposerControlIcon } from "./ComposerControl";
import { ComposerOptionsItems, type ComposerOptions } from "./ComposerOptionsControl";
import { focusRequestedPermission, useComposerMenuProps } from "./composerEventScope";
import { useComposerMenuState } from "./useComposerMenuState";
import { ComposerPermissionsSection, type RuntimeModeOption } from "./ComposerFooterControls";

export const CompactComposerControlsMenu = memo(function CompactComposerControlsMenu(props: {
  runtimeMode: RuntimeMode;
  runtimeModeOptions: ReadonlyArray<RuntimeModeOption>;
  /** Set while the options button is among the hidden blocks. */
  options?: ComposerOptions | undefined;
  /** Set while the Oh My Pi button is among the hidden blocks. */
  omp?: { target: OmpMenuTarget; onOpen: (panel: OmpPanelId) => void } | undefined;
  showPermissions: boolean;
  size?: "sm" | "xs";
  /** Close the portaled popup when its trigger hides. */
  hidden?: boolean;
  onRuntimeModeChange: (mode: RuntimeMode) => void;
}) {
  const gt = useGT();
  const composerFloatingLayerProps = useComposerMenuProps();
  const size = props.size ?? "sm";
  const [open, setOpen] = useComposerMenuState(props.hidden);
  const triggerRef = useRef<HTMLButtonElement>(null);

  return (
    <Menu
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => focusRequestedPermission(isOpen, triggerRef.current)}
    >
      <MenuTrigger
        render={
          <ComposerControl
            ref={triggerRef}
            size={size}
            className="shrink-0"
            aria-label={gt`More composer controls`}
            data-composer-shortcut={props.showPermissions ? "composer.mode" : undefined}
          />
        }
      >
        <ComposerControlIcon icon={EllipsisIcon} size={size} />
      </MenuTrigger>
      <MenuPopup align="start" {...composerFloatingLayerProps}>
        {props.omp !== undefined ? (
          <>
            <MenuSub>
              <MenuSubTrigger>
                <SettingsIcon />
                {gt`Oh My Pi`}
              </MenuSubTrigger>
              <MenuSubPopup>
                <OmpMenuItems
                  target={props.omp.target}
                  onOpen={(panel) => {
                    setOpen(false);
                    props.omp?.onOpen(panel);
                  }}
                />
              </MenuSubPopup>
            </MenuSub>
            {props.options !== undefined || props.showPermissions ? <MenuDivider /> : null}
          </>
        ) : null}
        {props.options !== undefined ? (
          <>
            <ComposerOptionsItems options={props.options} onChosen={() => setOpen(false)} />
            {props.showPermissions ? <MenuDivider /> : null}
          </>
        ) : null}
        {props.showPermissions ? (
          <ComposerPermissionsSection
            runtimeMode={props.runtimeMode}
            runtimeModeOptions={props.runtimeModeOptions}
            onRuntimeModeChange={props.onRuntimeModeChange}
          />
        ) : null}
      </MenuPopup>
    </Menu>
  );
});
