import { useGT } from "gt-react";
import { PiIcon } from "lucide-react";
import { memo } from "react";

import {
  ComposerControl,
  ComposerControlIcon,
  type ComposerControlSize,
} from "../chat/ComposerControl";
import { useComposerMenuProps } from "../chat/composerEventScope";
import { useComposerMenuState } from "../chat/useComposerMenuState";
import { Menu, MenuPopup, MenuTrigger } from "../ui/menu";
import { OmpMenuItems, type OmpMenuTarget, type OmpPanelId } from "./OmpMenu";

/** The Oh My Pi button beside the model picker; its menu opens one popup per entry. */
export const OmpComposerButton = memo(function OmpComposerButton(props: {
  readonly target: OmpMenuTarget;
  readonly size?: ComposerControlSize;
  readonly hidden?: boolean;
  readonly onOpen: (panel: OmpPanelId) => void;
}) {
  const gt = useGT();
  const size = props.size ?? "sm";
  const floatingLayerProps = useComposerMenuProps();
  const [open, setOpen] = useComposerMenuState(props.hidden);
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        render={
          <ComposerControl
            size={size}
            className="shrink-0 whitespace-nowrap"
            aria-label={gt`Oh My Pi`}
            data-omp-menu-trigger
          />
        }
      >
        <ComposerControlIcon icon={PiIcon} size={size} />
        <span data-composer-control-label className="sr-only sm:not-sr-only">
          {gt`Oh My Pi`}
        </span>
      </MenuTrigger>
      <MenuPopup align="start" {...floatingLayerProps}>
        <OmpMenuItems
          target={props.target}
          onOpen={(panel) => {
            setOpen(false);
            props.onOpen(panel);
          }}
        />
      </MenuPopup>
    </Menu>
  );
});
