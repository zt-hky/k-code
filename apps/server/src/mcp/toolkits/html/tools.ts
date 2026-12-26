import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import {
  HTML_RENDER_COLUMN_WIDTH,
  HTML_RENDER_LAYOUT_GUIDE,
  HTML_RENDER_MAX_FIT_HEIGHT,
  HTML_RENDER_MAX_HEIGHT,
  HTML_RENDER_MAX_TITLE_LENGTH,
  HTML_RENDER_MIN_HEIGHT,
  HTML_RENDER_THEME_GUIDE,
  HTML_RENDER_TOOL_NAME,
} from "@t3tools/shared/htmlRender";
import { UI_THEMES } from "@t3tools/shared/htmlRenderThemes";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";

import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const Html = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512_000));

const HtmlPath = Schema.String.annotate({
  description: "Absolute path to a full HTML document, not a fragment.",
});

const Ui = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000)).annotate({
  description: [
    "Prefer this for explanations, diagrams, comparisons, numbers, calculators, simulations, small games and choices: a short HTML fragment K-code styles and animates. No css, classes, script, preview or height.",
    'Kit: hero label title value unit icon; grid cols (child span); stack; row; card title icon tone; stat label value delta note icon trend="1,3,2"; callout icon tone; badge; tabs > tab label; slides > slide title; steps > step title done|active; meter label value max (kind=ring); chart type=bar|stack|line|area|donut unit with CSV body or each x y label; data-table with CSV body; compare with two children; rank name > li. Tones: info success warning danger. Icons: lucide names. Also plain HTML, inputs, and svg colored with var(--chart-1).',
    "Diagrams: <flow name live> with a Mermaid flowchart, stateDiagram-v2, erDiagram or sequenceDiagram body. Label lines after <br> are details, icons come from the words, `:::done|active|failed|waiting` shows a run's state, subgraph groups.",
    `Style: theme on the outer element, fitting the subject: ${Object.keys(UI_THEMES).join(" ")}. look=clear|glass|blocks|night, only when it suits.`,
    'Live: control names, `<let name value>` and set targets are variables. {expression} in text and attributes, if, each="item in list", set="n = n + 1; m = 0" on anything pressable (key="Space" too), <tick every="500" if="run" set="…"> for time. Functions: fmt(n, digits|\'USD\'|\'bytes\'|\'compact\') pct round sum avg min max clamp len range(from, to) random(from, to) pow sin sort slice put(list, at, value) swap has join map(list, x => …) filter count find fold(list, start, (a, x) => …).',
    'Answers: a form with a submit button, or send="text {name}" on a button (hold for a risky one), posts as the user\'s next message, so end your turn. At most two such buttons. copy="text" copies. An ask tool that takes an HTML form shows these elements too.',
  ].join("\n"),
});

const PAGE_RULES = [
  "Self-contained: inline <style> and <script>. Local images as absolute paths are inlined in full-access threads. Remote URLs load as-is.",
  "Relative paths do not load; embed fonts and other local files as data: URIs.",
  "Let content set height: vh, vb, vmax and their s/d/l variants are rejected; height:100% on html/body loops.",
].join(" ");

export const HtmlPreviewTool = Tool.make("html_preview", {
  description: `Check HTML before html_render. Returns PNG, contentHeight, and console output. ${PAGE_RULES} Theme and layout rules are in html_render.`,
  parameters: Schema.Struct({
    path: Schema.optional(HtmlPath),
    html: Schema.optional(Html),
    width: Schema.optional(
      Schema.Int.annotate({
        description: `CSS pixels, 240 to 1600. Default ${HTML_RENDER_COLUMN_WIDTH}. Use about 390 for phones.`,
      }),
    ),
    appearance: Schema.optional(
      Schema.Literals(["dark", "light"]).annotate({
        description: "Override viewer mode.",
      }),
    ),
  }),
  success: Schema.Struct({
    width: Schema.Int,
    contentHeight: Schema.Int,
    capturedHeight: Schema.Int,
    consoleMessages: Schema.Array(
      Schema.Struct({
        level: Schema.Literals(["log", "info", "warning", "error"]),
        text: Schema.String,
      }),
    ),
    missingImages: Schema.optional(Schema.Array(Schema.String)),
    screenshot: Schema.Struct({
      mimeType: Schema.Literal("image/png"),
      data: Schema.String,
      width: Schema.Int,
      height: Schema.Int,
    }),
  }),
  failure: OrchestratorMcpFailure,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    HtmlRender.HtmlRender,
  ],
})
  .annotate(Tool.Title, "Preview HTML")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

// This affects only the caller's thread, not its workspace, so read-only sandboxes and plan mode may use it.
const HtmlRenderTool = Tool.make(HTML_RENDER_TOOL_NAME, {
  description: `Show a visual (chart, diagram, explainer, form, mockup) inline in this thread, above your final reply. Pass one of ui, html or path. Do not announce or restate it. For html and path: frame fits height to ${HTML_RENDER_MAX_FIT_HEIGHT}px. On mobile, content past the given height scrolls. ${HTML_RENDER_LAYOUT_GUIDE} ${HTML_RENDER_THEME_GUIDE}`,
  parameters: Schema.Struct({
    path: Schema.optional(HtmlPath),
    html: Schema.optional(Html),
    ui: Schema.optional(Ui),
    title: Schema.String.check(
      Schema.isMinLength(1),
      Schema.isMaxLength(HTML_RENDER_MAX_TITLE_LENGTH),
    ),
    height: Schema.optional(
      Schema.Int.annotate({
        description: `Frame height for html or path in CSS pixels, ${HTML_RENDER_MIN_HEIGHT} to ${HTML_RENDER_MAX_HEIGHT}. Use the contentHeight from html_preview.`,
      }),
    ),
  }),
  success: Schema.Struct({
    htmlRender: Schema.Struct({
      attachmentId: Schema.String,
      title: Schema.String,
      height: Schema.Number,
      heights: Schema.optional(Schema.Array(Schema.Tuple([Schema.Int, Schema.Int]))),
      interactive: Schema.optional(Schema.Literal(true)),
    }),
    message: Schema.String,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    HtmlRender.HtmlRender,
  ],
})
  .annotate(Tool.Title, "Render HTML")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, true)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const HtmlPreviewToolkit = Toolkit.make(HtmlPreviewTool);

export const HtmlRenderToolkit = Toolkit.make(HtmlRenderTool);

export const HtmlToolkit = Toolkit.make(HtmlPreviewTool, HtmlRenderTool);
