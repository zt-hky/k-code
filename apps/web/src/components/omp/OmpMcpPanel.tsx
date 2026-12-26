import { useGT } from "gt-react";
import { PlugZapIcon } from "lucide-react";

import { OmpMcpServersView, useOmpMcpServers } from "../settings/OmpMcpDialog";
import { OmpPanelShell } from "./OmpPanelShell";
import type { OmpPanelProps } from "./ompPanelTypes";

export function OmpMcpPanel(props: OmpPanelProps) {
  const { target } = props;
  const gt = useGT();
  const ctl = useOmpMcpServers({
    environmentId: target.environmentId,
    instanceId: target.instanceId,
    projectId: target.projectId,
    readOnly: false,
  });
  return (
    <OmpPanelShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={gt`MCP servers`}
      icon={PlugZapIcon}
      note={gt`Changes also apply to omp in your terminal. In a running thread, send /mcp reload.`}
    >
      {ctl.canManage ? (
        <OmpMcpServersView
          environmentId={target.environmentId}
          instanceId={target.instanceId}
          ctl={ctl}
        />
      ) : (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {gt`You do not have permission to manage Oh My Pi here.`}
        </p>
      )}
    </OmpPanelShell>
  );
}
