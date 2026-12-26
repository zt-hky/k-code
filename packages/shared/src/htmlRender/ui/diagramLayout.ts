import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api.js";
import Elk from "elkjs/lib/elk.bundled.js";

import type { DiagramNode, GraphDiagram } from "./diagram.ts";

/**
 * Places a graph with ELK, the engine Mermaid itself lays out with. It runs where the page is built,
 * so pages carry only positions, and they are ready before the page is.
 */
export interface PlacedBox {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DiagramLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: ReadonlyArray<PlacedBox>;
  readonly groups: ReadonlyArray<PlacedBox>;
  /** In the order of the diagram's edges; one ELK left out has no points. */
  readonly edges: ReadonlyArray<{
    readonly points: ReadonlyArray<readonly [x: number, y: number]>;
    readonly label?: readonly [x: number, y: number];
  }>;
}

export interface PlacedDiagram {
  readonly across: DiagramLayout;
  readonly down: DiagramLayout;
  /** Downward with narrow boxes, for a phone. */
  readonly tight: DiagramLayout;
}

// Widths of the printable ASCII characters in hundredths of an em: the wider of the kit's two fonts
// at weight 600, so a box fits its text in every look.
const WIDTHS = [
  24, 24, 38, 59, 66, 92, 68, 20, 31, 31, 42, 57, 23, 42, 23, 51, 68, 43, 64, 64, 64, 66, 62, 54,
  64, 62, 31, 31, 55, 55, 55, 58, 94, 71, 70, 72, 71, 62, 60, 73, 72, 29, 62, 67, 59, 90, 75, 76,
  66, 76, 69, 67, 58, 70, 71, 99, 66, 61, 58, 38, 49, 38, 52, 57, 28, 58, 62, 58, 62, 59, 43, 62,
  60, 27, 31, 63, 30, 89, 60, 60, 62, 62, 41, 55, 43, 60, 58, 84, 63, 57, 57, 40, 28, 40, 52,
];

function textWidth(text: string, size: number): number {
  let width = 0;
  // Accents sit on their letter and take no room of their own.
  for (const character of text.normalize("NFD")) {
    const code = character.codePointAt(0)!;
    if (code >= 0x300 && code <= 0x36f) continue;
    width += WIDTHS[code - 32] ?? (code < 0x2e80 ? 66 : 100);
  }
  return (width * size) / 100;
}

const TITLE = 14.5;
const DETAIL = 12.5;
const MAX_TEXT = 190;
/** Beside this, a tight box wraps its words, shows no icon and hangs its status on the corner. */
const TIGHT_TEXT = 92;

/** How many lines the page needs for the text at this width, breaking at spaces as it does. */
function lineCount(text: string, size: number, room: number): number {
  let count = 0;
  for (const paragraph of text.split("\n")) {
    let used = Infinity;
    for (const word of paragraph.split(/\s+/)) {
      const width = textWidth(word, size);
      if (used + width + size * 0.25 > room) {
        count += Math.max(1, Math.ceil(width / room));
        used = width;
      } else used += width + size * 0.25;
    }
  }
  return count;
}

function boxSize(
  node: DiagramNode,
  tight: boolean,
): { readonly width: number; readonly height: number } {
  if (node.shape === "dot") return { width: 22, height: 22 };
  if (node.rows !== undefined) {
    const widest = Math.max(
      textWidth(node.title, 15) + 44,
      ...node.rows.map(
        ([name, type, key]) => textWidth(name, 13) + textWidth(type, 12.5) + (key ? 36 : 0) + 26,
      ),
    );
    return {
      width: Math.ceil(widest) + 32,
      height: 46 + node.rows.length * 28 + (node.rows.length ? 8 : 0),
    };
  }
  const natural = Math.max(
    ...node.title.split("\n").map((line) => textWidth(line, TITLE)),
    ...node.detail.split("\n").map((line) => textWidth(line, DETAIL)),
  );
  const word = (text: string, size: number) =>
    Math.max(...text.split(/\s+/).map((part) => textWidth(part, size)));
  const most = tight
    ? Math.max(TIGHT_TEXT, word(node.title, TITLE), word(node.detail, DETAIL))
    : MAX_TEXT;
  const room = Math.min(most, Math.max(24, natural)) + 4;
  const lines = lineCount(node.title, TITLE, room);
  const details = node.detail === "" ? 0 : lineCount(node.detail, DETAIL, room);
  if (tight) {
    return {
      width: Math.ceil(room) + (node.shape === "decision" ? 44 : 20),
      height: 18 + lines * 19 + details * 17,
    };
  }
  const mark = (node.icon === undefined ? 0 : 42) + (node.status === undefined ? 0 : 24);
  const inset = node.shape === "decision" ? 48 : 30;
  return {
    width: Math.ceil(room + mark + inset),
    height: Math.max(node.icon === undefined ? 42 : 52, 22 + lines * 19 + details * 17),
  };
}

async function layout(
  graph: GraphDiagram,
  direction: "RIGHT" | "DOWN",
  tight = false,
): Promise<DiagramLayout> {
  const side = tight ? 9 : 18;
  const children = (group: string | undefined): ElkNode[] => [
    ...graph.nodes
      .filter((node) => node.group === group)
      .map((node) => ({ id: `n:${node.id}`, ...boxSize(node, tight) })),
    ...graph.groups
      .filter(({ parent }) => parent === group)
      .map(({ id, title }) => ({
        id: `g:${id}`,
        children: children(id),
        layoutOptions: {
          "elk.padding": `[top=${title === "" ? side : 28 + side},left=${side},bottom=${side},right=${side}]`,
          "elk.nodeSize.constraints": "MINIMUM_SIZE",
          "elk.nodeSize.minimum": `(${Math.ceil(textWidth(title, 14)) + 40},0)`,
        },
      })),
  ];
  const groups = new Set(graph.groups.map(({ id }) => id));
  const end = (id: string) => `${groups.has(id) ? "g" : "n"}:${id}`;
  const edges: ElkExtendedEdge[] = graph.edges.map(({ from, to, label }, at) => ({
    id: String(at),
    sources: [end(from)],
    targets: [end(to)],
    labels:
      label === ""
        ? []
        : [{ text: label, width: Math.ceil(textWidth(label, 12.5)) + 16, height: 22 }],
  }));
  const placed: ElkNode = await new Elk.default().layout({
    id: "root",
    children: children(undefined),
    edges,
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": direction,
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.json.shapeCoords": "ROOT",
      "elk.json.edgeCoords": "ROOT",
      "elk.padding": "[top=4,left=4,bottom=4,right=4]",
      "elk.spacing.nodeNode": tight ? "12" : direction === "RIGHT" ? "22" : "30",
      "elk.spacing.edgeNode": tight ? "12" : "20",
      "elk.spacing.edgeEdge": tight ? "8" : "14",
      "elk.spacing.edgeLabel": "2",
      "elk.layered.spacing.nodeNodeBetweenLayers":
        direction === "RIGHT" ? "46" : tight ? "26" : "38",
      "elk.layered.spacing.edgeNodeBetweenLayers": tight ? "12" : "20",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "14",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.crossingMinimization.forceNodeModelOrder": "false",
      "elk.edgeLabels.inline": "true",
      "elk.layered.mergeEdges": "false",
    },
  });
  const nodes: PlacedBox[] = [];
  const frames: PlacedBox[] = [];
  const collect = (parent: ElkNode) => {
    for (const { id, x = 0, y = 0, width = 0, height = 0, children: inner } of parent.children ??
      []) {
      (id.startsWith("g:") ? frames : nodes).push({ id: id.slice(2), x, y, width, height });
      if (inner) collect({ id, children: inner });
    }
  };
  collect(placed);
  return {
    width: Math.ceil(placed.width ?? 0),
    height: Math.ceil(placed.height ?? 0),
    nodes,
    groups: frames,
    edges: (placed.edges ?? []).map(({ sections, labels }) => {
      const label = labels?.[0];
      return {
        points: (sections ?? []).flatMap(({ startPoint, bendPoints = [], endPoint }) =>
          [startPoint, ...bendPoints, endPoint].map(({ x, y }) => [x, y] as const),
        ),
        ...(label === undefined
          ? {}
          : {
              label: [
                (label.x ?? 0) + (label.width ?? 0) / 2,
                (label.y ?? 0) + (label.height ?? 0) / 2,
              ] as const,
            }),
      };
    }),
  };
}

/** Every way the diagram can run, since the page only learns its width when it is shown. */
export async function placeDiagram(graph: GraphDiagram): Promise<PlacedDiagram | undefined> {
  try {
    const [across, down, tight] = await Promise.all([
      layout(graph, "RIGHT"),
      layout(graph, "DOWN"),
      layout(graph, "DOWN", true),
    ]);
    return { across, down, tight };
  } catch {
    // ELK rejects a few impossible nestings, such as a group linked to its own content.
    return undefined;
  }
}
