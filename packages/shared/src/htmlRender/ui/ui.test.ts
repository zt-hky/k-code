import { wcagContrast } from "culori/fn";
import { describe, expect, it } from "vite-plus/test";

import { parseDiagram, type GraphDiagram } from "./diagram.ts";
import { placeDiagram, type PlacedBox } from "./diagramLayout.ts";
import { uiDocument, uiMarkupProblems } from "./document.ts";
import { compileUiExpression } from "./expression.ts";
import { UI_THEMES, uiThemeCss } from "./themes.ts";

const evaluate = (source: string, values: Record<string, number> = {}) =>
  compileUiExpression(source).evaluate((name) => values[name]);

const inertMarkup = async (markup: string) =>
  /<template id="t3-ui-source">([^]*?)<\/template>/.exec(
    await uiDocument({ markup, title: "Test" }),
  )![1];

describe("compileUiExpression", () => {
  it("reads a value braced like text, but keeps an object an object", () => {
    expect(evaluate("{gb * 0.02 + 1}", { gb: 100 })).toBe(3);
    expect(evaluate("{gb: 2, 'at': 1}")).toEqual({ gb: 2, at: 1 });
  });

  it("gives up on an expression that would hang the page", () => {
    const nested = "map(range(1, 2000), x => map(range(1, 2000), y => sum(range(1, 2000))))";
    expect(() => evaluate(nested)).toThrow("Too much");
  });
});

describe("uiDocument", () => {
  it("closes the tags writers leave open, which would swallow the rest of the page", async () => {
    expect(
      await inertMarkup('<let name="n" value="2"><let name="m" value="n / 2"/><p>{m}</p>'),
    ).toBe('<let name="n" value="2"></let><let name="m" value="n / 2"></let><p>{m}</p>');
    const closed = '<meter label="Used" value="3"></meter><br/><input name="a"/>';
    expect(await inertMarkup(closed)).toBe(closed);
  });

  it("keeps a comparison from starting a tag", async () => {
    const markup = "<p>{n <b ? 'few' : 'many'}</p>";
    expect(uiMarkupProblems(markup)).toEqual([]);
    expect(await inertMarkup(markup)).toBe("<p>{n &lt;b ? 'few' : 'many'}</p>");
  });

  it("draws a Mermaid block however its class is written, and no other code block", async () => {
    const source = "flowchart LR\na --> b";
    for (const block of [
      `<pre class="mermaid">${source}</pre>`,
      `<pre id='x' class='big mermaid'>${source}</pre>`,
      `<pre class=mermaid>${source}</pre>`,
      `<pre><code class="language-mermaid">${source}</code></pre>`,
    ]) {
      expect(await inertMarkup(block), block).toMatch(/^<flow[^>]* diagram="0">/);
    }
    const code = '<pre><code class="language-ts">mermaid.run()</code></pre>';
    expect(await inertMarkup(code)).toBe(code);
  });

  it("never lets the markup end its inert part", async () => {
    const page = await uiDocument({
      markup: "<p>a</p></temp</templatelate><script>parent.x()</script>",
      title: "</title><script>x</script>",
    });
    expect(page.match(/<\/template/g)).toHaveLength(1);
    expect(page.indexOf("parent.x()")).toBeLessThan(page.indexOf("</template"));
    expect(page).not.toContain("<script>x</script>");
  });
});

describe("uiMarkupProblems", () => {
  it("names what the page would drop, once", () => {
    expect(uiMarkupProblems('<foo></foo><bar></bar><p onclick="x()">a</p>')).toEqual([
      expect.stringContaining("onclick"),
      expect.stringMatching(/^Unknown: <foo> <bar>\. Kit elements: badge,/),
    ]);
    expect(uiMarkupProblems('<div style="height:{v}px"></div>')).toHaveLength(1);
  });

  it("reads code samples as text", () => {
    expect(uiMarkupProblems("<pre><script>x</script></pre><code>{a b}</code>")).toEqual([]);
  });
});

const graph = (source: string): GraphDiagram => {
  const diagram = parseDiagram(source);
  if (diagram?.kind !== "graph") throw new Error("Not a graph");
  return diagram;
};

describe("diagrams", () => {
  it("reads fan-out, chains, edge text and run states", () => {
    const diagram = graph(`flowchart LR
      subgraph src [Sources]
        a[(Orders<br/>2 TB)] & b[Kafka]
      end
      a & b -->|nightly| c{Valid?}:::failed -.-> d[Report]
      class d waiting`);
    expect(diagram.edges.map(({ from, to, label }) => `${from}>${to}:${label}`)).toEqual([
      "a>c:nightly",
      "b>c:nightly",
      "c>d:",
    ]);
    expect(diagram.nodes.find(({ id }) => id === "a")).toMatchObject({
      title: "Orders",
      detail: "2 TB",
      group: "src",
      shape: "store",
    });
    expect(diagram.nodes.map(({ status }) => status)).toEqual([
      undefined,
      undefined,
      "failed",
      "waiting",
    ]);
  });

  it("leaves a diagram it cannot read to be shown as text", () => {
    expect(parseDiagram("gantt\n title Plan\n section A")).toBeUndefined();
    expect(parseDiagram("")).toBeUndefined();
  });

  it("places every box clear of the others, in every layout", async () => {
    const names = Array.from({ length: 12 }, (_, at) => `n${at}[Step number ${at}]`);
    const placed = (await placeDiagram(
      graph(
        `flowchart TD\n${names.map((name, at) => `n${Math.floor(at / 3)} --> ${name}`).join("\n")}`,
      ),
    ))!;
    const overlap = (left: PlacedBox, right: PlacedBox) =>
      left.x < right.x + right.width &&
      right.x < left.x + left.width &&
      left.y < right.y + right.height &&
      right.y < left.y + left.height;
    for (const { nodes } of [placed.across, placed.down, placed.tight]) {
      expect(nodes).toHaveLength(12);
      const clashes = nodes.flatMap((left, at) =>
        nodes.slice(at + 1).filter((right) => overlap(left, right)),
      );
      expect(clashes).toEqual([]);
    }
    // The phone layout has to earn its place.
    expect(placed.tight.width).toBeLessThan(placed.down.width);
  });
});

it("every color set keeps text on its fills readable, in both modes", () => {
  const css = uiThemeCss(
    Object.keys(UI_THEMES)
      .map((name) => `<p theme="${name}">`)
      .join(""),
  );
  const blocks = [...css.matchAll(/(\[data-theme="\w+"\])\{([^}]*)\}/g)];
  expect(blocks).toHaveLength(Object.keys(UI_THEMES).length * 2);
  for (const [, set, block = ""] of blocks) {
    const color = (name: string) => new RegExp(`--${name}:([^;]+);`).exec(block)![1]!;
    for (const fill of ["primary", "set-vivid"]) {
      expect(
        wcagContrast(color(fill), color(`${fill}-foreground`)),
        `${set} ${fill}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});
