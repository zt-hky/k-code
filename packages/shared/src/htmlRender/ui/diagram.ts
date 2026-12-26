/**
 * Reads the Mermaid diagrams agents already write: flowcharts, state diagrams, entity diagrams and
 * sequence diagrams. Only what they say is kept; how they look is the kit's.
 */
export type DiagramShape = "box" | "round" | "decision" | "store" | "dot";
export type DiagramStatus = "done" | "active" | "failed" | "waiting";

export interface DiagramNode {
  readonly id: string;
  title: string;
  /** The lines under the title. */
  detail: string;
  shape: DiagramShape;
  icon?: string | undefined;
  status?: DiagramStatus | undefined;
  group?: string | undefined;
  /** Columns of an entity: name, type and key. */
  rows?: Array<readonly [name: string, type: string, key: string]>;
}

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly dashed: boolean;
  readonly thick: boolean;
  /** Which ends carry an arrow. */
  readonly arrow: "none" | "end" | "both";
}

export interface DiagramGroup {
  readonly id: string;
  title: string;
  readonly parent?: string | undefined;
}

export interface GraphDiagram {
  readonly kind: "graph";
  readonly horizontal: boolean;
  readonly nodes: ReadonlyArray<DiagramNode>;
  readonly edges: ReadonlyArray<DiagramEdge>;
  readonly groups: ReadonlyArray<DiagramGroup>;
}

export type SequenceStep =
  | {
      readonly kind: "message";
      readonly from: string;
      readonly to: string;
      readonly text: string;
      readonly dashed: boolean;
    }
  | { readonly kind: "note"; readonly over: ReadonlyArray<string>; readonly text: string }
  | { readonly kind: "open" | "else"; readonly text: string }
  | { readonly kind: "close" };

export interface SequenceDiagram {
  readonly kind: "sequence";
  readonly actors: ReadonlyArray<{
    readonly id: string;
    readonly title: string;
    readonly icon?: string | undefined;
  }>;
  readonly steps: ReadonlyArray<SequenceStep>;
}

export type Diagram = GraphDiagram | SequenceDiagram;

const MAX_NODES = 120;
const MAX_STEPS = 200;

/** What a name is about, so a diagram has icons without the agent naming any. */
const ICONS: ReadonlyArray<readonly [icon: string, words: RegExp]> = [
  ["user", /\b(?:users?|clients?|customers?|người dùng|khách( hàng)?|actor)\b/iu],
  ["flame", /\bspark\b/i],
  ["zap", /\b(?:lambda|functions?|trigger|event|serverless)\b/i],
  ["waves", /\b(?:kafka|kinesis|streams?|pulsar|flink)\b/i],
  ["inbox", /\b(?:queues?|sqs|rabbitmq|hàng đợi|buffer|topic)\b/iu],
  ["archive", /\b(?:s3|bucket|blob|object store|lake|parquet|iceberg|delta)\b/i],
  [
    "database",
    /\b(?:db|databases?|postgres\w*|mysql|dynamo\w*|rds|mongo\w*|cassandra|oracle|cơ sở dữ liệu)\b/iu,
  ],
  ["memory-stick", /\b(?:cache|redis|memcached|ram|memory)\b/i],
  ["warehouse", /\b(?:warehouse|redshift|bigquery|snowflake|kho)\b/iu],
  ["shield-check", /\b(?:auth\w*|login|iam|security|firewall|waf|xác thực|bảo mật)\b/iu],
  ["key", /\b(?:token|secret|kms|jwt|key)\b/i],
  ["share-2", /\b(?:load balancer|alb|elb|gateway|router|proxy|nginx|ingress|cân bằng tải)\b/iu],
  ["globe", /\b(?:browser|web|cdn|cloudfront|internet|dns|route ?53)\b/i],
  ["smartphone", /\b(?:mobile|app|ios|android|điện thoại)\b/iu],
  ["credit-card", /\b(?:payments?|card|thanh toán|thẻ)\b/iu],
  ["landmark", /\b(?:bank|ngân hàng|napas|swift|ledger|sổ cái)\b/iu],
  ["receipt", /\b(?:invoice|bill\w*|hóa đơn|chứng từ|kế toán|accounting)\b/iu],
  ["brain", /\b(?:model|ml|ai|llm|train\w*|inference|mô hình)\b/iu],
  ["chart-column", /\b(?:report|dashboard|bi|analytics|metrics?|báo cáo)\b/iu],
  ["file-text", /\b(?:files?|csv|excel|sftp|tệp|hồ sơ|chứng từ)\b/iu],
  ["download", /\b(?:ingest|extract|import|nạp|thu thập)\b/iu],
  ["mail", /\b(?:e-?mail|ses|smtp)\b/i],
  ["bell", /\b(?:notif\w*|alert|sns|thông báo|cảnh báo)\b/iu],
  ["test-tube", /\b(?:tests?|validat\w*|kiểm (?:tra|thử)|quality)\b/iu],
  ["hammer", /\b(?:build|compile|package)\b/i],
  ["rocket", /\b(?:deploy|release|launch|triển khai)\b/iu],
  ["git-branch", /\b(?:git\w*|commit|merge|pull request|pr)\b/i],
  ["container", /\b(?:docker|container|pods?|ecs|eks|k8s|kubernetes)\b/i],
  ["clock", /\b(?:cron|schedul\w*|airflow|timer|lịch)\b/iu],
  ["server", /\b(?:servers?|api|services?|backend|ec2|workers?|máy chủ|dịch vụ)\b/iu],
  ["workflow", /\b(?:etl|transform|pipeline|dbt|join|aggregate|xử lý)\b/iu],
];

const guessIcon = (text: string) => ICONS.find(([, words]) => words.test(text))?.[0];

const STATUS: Readonly<Record<string, DiagramStatus>> = {
  done: "done",
  success: "done",
  ok: "done",
  active: "active",
  running: "active",
  current: "active",
  failed: "failed",
  error: "failed",
  crit: "failed",
  waiting: "waiting",
  pending: "waiting",
  skipped: "waiting",
};
const statusOf = (name: string | undefined) =>
  name !== undefined && Object.hasOwn(STATUS, name.toLowerCase())
    ? STATUS[name.toLowerCase()]
    : undefined;

/** Splits a label into its icon, title and the smaller lines below. */
function readLabel(label: string) {
  const plain = label
    .trim()
    .replace(/^"([\s\S]*)"$/, "$1")
    .replace(/^`([\s\S]*)`$/, "$1")
    .replace(/<br\s*\/?>|\\n/gi, "\n")
    .replace(/<[^>]*>|\*\*/g, "")
    .replace(/#(\w+);/g, (_, code: string) =>
      /^\d+$/.test(code)
        ? String.fromCodePoint(Math.min(Number(code), 0x10ffff))
        : code === "quot"
          ? '"'
          : "",
    );
  const [, named, rest = plain] =
    /^(?:fa[bsr]?:(?:fa-)?|icon:|lucide:)([\w-]+)\s*([\s\S]*)$/i.exec(plain) ?? [];
  const [title = "", ...detail] = rest.split("\n").map((line) => line.trim());
  return { icon: named?.toLowerCase() ?? guessIcon(rest), title, detail: detail.join("\n") };
}

const NODE = new RegExp(
  String.raw`^([\p{L}\p{N}_]+(?:[-.][\p{L}\p{N}_]+)*)` +
    String.raw`(?:@\{([^}]*)\}|\[\(("[^"]*"|[^\]]*?)\)\]|\(\[("[^"]*"|[^\]]*?)\]\)|\[\[("[^"]*"|[^\]]*?)\]\]` +
    String.raw`|\(\(\(?("[^"]*"|[^)]*?)\)?\)\)|\{\{("[^"]*"|[^}]*?)\}\}|\[[/\\]?("[^"]*"|[^\]]*?)[/\\]?\]` +
    String.raw`|\(("[^"]*"|[^)]*)\)|\{("[^"]*"|[^}]*)\}|>("[^"]*"|[^\]]*)\])?(?::::([\w-]+))?\s*`,
  "u",
);
const LINK =
  /^(?:\w+@)?(?:(<|[xo](?=[-=.]))?(-{2,}|={2,}|-\.+-?)(?!\s*[>xo-]?\|)\s*("[^"]*"|[^\s"|<>=-][^|<>]*?)\s*(-{2,}|={2,}|\.+-)([>xo])?(?=\s|$|[^->])|(<|[xo](?=[-=.]))?(-{2,}|={2,}|-\.+-|~{3,})([>xo])?(?:\s*\|("[^"]*"|[^|]*)\|)?)\s*/;

function readFlow(
  lines: ReadonlyArray<string>,
  direction: string | undefined,
): GraphDiagram | undefined {
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const groups = new Map<string, DiagramGroup>();
  const open: string[] = [];
  const classes: Array<readonly [ids: string, name: string]> = [];

  const place = (id: string): DiagramNode => {
    let node = nodes.get(id);
    if (node === undefined) {
      node = { id, title: id, detail: "", shape: "box", icon: guessIcon(id) };
      nodes.set(id, node);
    }
    if (open.length > 0) node.group ??= open.at(-1);
    return node;
  };

  for (const line of lines) {
    const start = /^subgraph\s+(?:([\p{L}\p{N}_-]+)\s*\[([^\]]*)\]|(.+))$/iu.exec(line);
    if (start || /^subgraph$/i.test(line)) {
      const title = readLabel(start?.[2] ?? start?.[3] ?? "").title;
      const id = start?.[1] ?? (title || `group-${groups.size}`);
      groups.set(id, { id, title, parent: open.at(-1) });
      open.push(id);
      continue;
    }
    if (/^end$/i.test(line)) {
      open.pop();
      continue;
    }
    const styled = /^class\s+([\w\s,-]+?)\s+([\w-]+)$/.exec(line);
    if (styled) {
      classes.push([styled[1]!, styled[2]!]);
      continue;
    }
    if (/^(?:classDef|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) continue;

    let rest = line;
    const several = (): string[] | undefined => {
      const ids: string[] = [];
      for (;;) {
        const match = NODE.exec(rest);
        if (match === null) return undefined;
        const [
          text,
          id = "",
          data,
          store,
          pill,
          routine,
          circle,
          hexagon,
          box,
          round,
          decision,
          flag,
          name,
        ] = match;
        const label =
          store ?? pill ?? routine ?? circle ?? hexagon ?? box ?? round ?? decision ?? flag;
        if (!groups.has(id)) {
          const node = place(id);
          if (label !== undefined) {
            Object.assign(node, readLabel(label));
            node.shape =
              store !== undefined
                ? "store"
                : (decision ?? hexagon) !== undefined
                  ? "decision"
                  : (pill ?? circle ?? round) !== undefined
                    ? "round"
                    : "box";
          }
          if (data !== undefined) {
            const read = (key: string) =>
              new RegExp(String.raw`\b${key}:\s*(?:"([^"]*)"|([^,]*))`)
                .exec(data)
                ?.slice(1)
                .find(Boolean);
            Object.assign(node, readLabel(read("label") ?? node.title));
            const icon = read("icon")?.replace(/^.*:(?:fa-)?/, "");
            if (icon) node.icon = icon;
            if (/diam|decision|hex/.test(read("shape") ?? "")) node.shape = "decision";
            if (/cyl|db|disk/.test(read("shape") ?? "")) node.shape = "store";
          }
          node.status = statusOf(name) ?? node.status;
        }
        ids.push(id);
        rest = rest.slice(text.length);
        if (!rest.startsWith("&")) return ids;
        rest = rest.slice(1).trimStart();
      }
    };

    let from = several();
    if (from === undefined || nodes.size > MAX_NODES) return undefined;
    while (rest !== "") {
      const link = LINK.exec(rest);
      if (link === null) return undefined;
      rest = rest.slice(link[0].length);
      const [, tail, stroke, middle, , head, tail2, stroke2, head2, piped] = link;
      const drawn = stroke ?? stroke2 ?? "--";
      const to = several();
      if (to === undefined) return undefined;
      if (!drawn.startsWith("~")) {
        const [first, last] = [tail ?? tail2, head ?? head2];
        for (const source of from) {
          for (const target of to) {
            edges.push({
              from: source,
              to: target,
              label: readLabel(middle ?? piped ?? "").title,
              dashed: drawn.includes("."),
              thick: drawn.startsWith("="),
              arrow: first !== undefined && last !== undefined ? "both" : last ? "end" : "none",
            });
          }
        }
      }
      from = to;
    }
  }
  for (const [ids, name] of classes) {
    const status = statusOf(name);
    if (status === undefined) continue;
    for (const id of ids.split(/[\s,]+/)) {
      const node = nodes.get(id);
      if (node) node.status = status;
    }
  }
  if (nodes.size === 0) return undefined;
  // An empty group would be drawn as a stray box.
  const used = new Set<string>();
  for (const { group } of nodes.values()) {
    for (let at = group; at !== undefined && !used.has(at); at = groups.get(at)?.parent)
      used.add(at);
  }
  const ends = (id: string) => nodes.has(id) || used.has(id);
  return {
    kind: "graph",
    horizontal: /^(?:LR|RL)$/i.test(direction ?? ""),
    nodes: [...nodes.values()],
    edges: edges.filter(({ from, to }) => ends(from) && ends(to)),
    groups: [...groups.values()].filter(({ id }) => used.has(id)),
  };
}

function readStates(lines: ReadonlyArray<string>): GraphDiagram | undefined {
  const flow: string[] = [];
  let direction = "TB";
  let dots = 0;
  const end = (name: string, start: boolean) => {
    if (name !== "[*]") return name;
    dots += 1;
    return start ? `start_dot_${dots}` : `end_dot_${dots}`;
  };
  for (const line of lines) {
    const turned = /^direction\s+(\w+)/.exec(line);
    const link =
      /^(\[\*\]|[\p{L}\p{N}_.-]+)\s*-->\s*(\[\*\]|[\p{L}\p{N}_.-]+)(?::::[\w-]+)?\s*(?::\s*(.*))?$/u.exec(
        line,
      );
    const alias = /^state\s+"([^"]*)"\s+as\s+([\p{L}\p{N}_.-]+)/u.exec(line);
    const nested = /^state\s+(?:"([^"]*)"\s+as\s+)?([\p{L}\p{N}_.-]+)\s*\{$/u.exec(line);
    const choice = /^state\s+([\p{L}\p{N}_.-]+)\s*<<(?:choice|fork|join)>>/u.exec(line);
    const told = /^([\p{L}\p{N}_.-]+)\s*:\s*(.+)$/u.exec(line);
    if (turned) direction = turned[1]!;
    else if (link) {
      const label = link[3] ? `|"${link[3].replaceAll('"', "'")}"|` : "";
      flow.push(`${end(link[1]!, true)} -->${label} ${end(link[2]!, false)}`);
    } else if (nested) flow.push(`subgraph ${nested[2]}[${nested[1] ?? nested[2]}]`);
    else if (alias) flow.push(`${alias[2]}("${alias[1]}")`);
    else if (choice) flow.push(`${choice[1]}{"?"}`);
    else if (line === "}") flow.push("end");
    else if (told) flow.push(`${told[1]}("${told[2]!.replaceAll('"', "'")}")`);
    else if (/^(?:class|classDef)\b/.test(line)) flow.push(line);
  }
  const graph = readFlow(flow, direction);
  for (const node of graph?.nodes ?? []) {
    if (/^(?:start|end)_dot_\d+$/.test(node.id)) {
      Object.assign(node, { title: "", icon: undefined, shape: "dot" });
      if (node.id.startsWith("end")) node.detail = "end";
    } else {
      if (node.shape === "box") node.shape = "round";
      // State names cannot hold spaces, so authors write underscores.
      if (node.title === node.id) node.title = node.id.replaceAll("_", " ");
    }
  }
  return graph;
}

const ENDS: Readonly<Record<string, string>> = { "|": "1", o: "0", "}": "n", "{": "n" };

function readEntities(lines: ReadonlyArray<string>): GraphDiagram | undefined {
  const nodes = new Map<string, DiagramNode>();
  const edges: DiagramEdge[] = [];
  const place = (id: string, title = id) => {
    let node = nodes.get(id);
    if (node === undefined) {
      node = { id, title, detail: "", shape: "box", icon: "table", rows: [] };
      nodes.set(id, node);
    }
    return node;
  };
  let open: DiagramNode | undefined;
  for (const line of lines) {
    if (open !== undefined) {
      if (line === "}") open = undefined;
      else {
        const field =
          /^([\w[\]().,-]+)\s+([\p{L}\p{N}_-]+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?/u.exec(
            line,
          );
        if (field) open.rows!.push([field[2]!, field[1]!, (field[3] ?? "").replaceAll(/\s/g, "")]);
      }
      continue;
    }
    const block = /^([\p{L}\p{N}_-]+)(?:\s*\[\s*"?([^\]"]*)"?\s*\])?\s*\{$/u.exec(line);
    if (block) {
      open = place(block[1]!, block[2]);
      continue;
    }
    const link =
      /^([\p{L}\p{N}_-]+)\s+([|}o]{2})(--|\.\.)([|{o]{2})\s+([\p{L}\p{N}_-]+)\s*(?::\s*(.*))?$/u.exec(
        line,
      );
    if (link === null) continue;
    const [, from = "", left = "", line2, right = "", to = "", label = ""] = link;
    place(from);
    place(to);
    const count = (marks: string) => ([...marks].some((mark) => ENDS[mark] === "n") ? "n" : "1");
    const words = label.trim().replace(/^"(.*)"$/, "$1");
    edges.push({
      from,
      to,
      label: `${count(left)} : ${count(right)}${words ? `  ${words}` : ""}`,
      dashed: line2 === "..",
      thick: false,
      arrow: "none",
    });
  }
  return nodes.size === 0 || nodes.size > MAX_NODES
    ? undefined
    : { kind: "graph", horizontal: true, nodes: [...nodes.values()], edges, groups: [] };
}

function readSequence(lines: ReadonlyArray<string>): SequenceDiagram | undefined {
  const actors = new Map<string, { id: string; title: string; icon?: string | undefined }>();
  const steps: SequenceStep[] = [];
  const place = (id: string, label = id) => {
    if (!actors.has(id)) {
      const { title, icon } = readLabel(label);
      actors.set(id, { id, title, icon });
    }
    return id;
  };
  for (const line of lines.slice(0, MAX_STEPS)) {
    const actor = /^(?:create\s+)?(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(line);
    const message = /^(.+?)\s*(<<)?(--?)(>>|>|x|\))\s*[+-]?\s*(.+?)\s*:\s*(.*)$/.exec(line);
    const note = /^note\s+(?:over|left of|right of)\s+([^:]+):\s*(.*)$/i.exec(line);
    const block = /^(?:loop|alt|opt|par|critical|break)\b\s*(.*)$/.exec(line);
    const next = /^(?:else|and|option)\b\s*(.*)$/.exec(line);
    if (actor) {
      place(actor[2]!, actor[3]);
      if (actor[1] === "actor") actors.get(actor[2]!)!.icon ??= "user";
    } else if (note) {
      const over = note[1]!.split(",").map((id) => place(id.trim()));
      steps.push({ kind: "note", over, text: readLabel(note[2]!).title });
    } else if (block) steps.push({ kind: "open", text: block[1]! });
    else if (next) steps.push({ kind: "else", text: next[1]! });
    else if (/^end$/.test(line)) steps.push({ kind: "close" });
    else if (message) {
      steps.push({
        kind: "message",
        from: place(message[1]!),
        to: place(message[5]!),
        text: message[6]!.replace(/<br\s*\/?>/gi, " "),
        dashed: message[3] === "--",
      });
    }
  }
  return actors.size === 0 || actors.size > 12
    ? undefined
    : { kind: "sequence", actors: [...actors.values()], steps };
}

/** Reads a diagram, or returns undefined when the kit does not draw its kind. */
export function parseDiagram(source: string): Diagram | undefined {
  const lines = source
    .replace(/^\s*---[\s\S]*?\n\s*---/, "")
    .split("\n")
    .flatMap((line) => (/["|]/.test(line) ? [line] : line.split(";")))
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("%%"));
  const [, kind, direction] = /^(\S+)\s*(\w*)/.exec(lines[0] ?? "") ?? [];
  const body = lines.slice(1);
  switch (kind) {
    case "flowchart":
    case "graph":
    case "flowchart-elk":
      return readFlow(body, direction);
    case "stateDiagram":
    case "stateDiagram-v2":
      return readStates(body);
    case "erDiagram":
      return readEntities(body);
    case "sequenceDiagram":
      return readSequence(body);
    default:
      return undefined;
  }
}
