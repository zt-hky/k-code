---
name: interactive-ui
description: Answer and ask with an interactive page instead of prose in K-code. Use whenever the user wants to understand, learn, explore, compare, estimate or decide something ("explain", "how does X work", "which one", "tìm hiểu", "giải thích", "so sánh", "nên chọn"), and before every question to the user whose options differ in looks, structure, cost or risk, so they see each option before they pick.
---

# Interactive UI

A reader who can see and try a thing understands it faster than one who reads about it. In K-code you draw that page with a few lines of markup: the `ui` parameter of the `html_render` tool. Its description lists every element. This skill says when to use it and what to draw.

If `html_render` is not available, you are not in K-code: answer in text.

## Decide: text or a page

Text is the default. Draw when one of these holds, without being asked and without announcing it:

1. **They ask to see it**: "show me", "draw", "visualize", "vẽ", "cho xem", "minh họa".
2. **They name a visual**: "a table of X against Y", "state machine of an order", "timeline of the incident". The name is the request, so draw it instead of describing it.
3. **They want to understand or decide, and the subject has a shape**: steps, parts that connect, numbers over time, options side by side, a "what if" with a value to change.

Stay in text for a fact, a yes or no, a code change report, an error with one cause, or when they ask for text. If they want a file to keep or send, write the file.

One page per idea. Put words between two pages, never two pages in a row.

## Explain with a page

| The user wants to know               | Draw                                                                  |
| ------------------------------------ | --------------------------------------------------------------------- |
| How a process or system works        | `flow`: a flowchart, or a sequence diagram when parties exchange data |
| Where a run stands, or why it failed | `flow` with `:::done`, `:::active` and `:::failed`                    |
| How A differs from B                 | `grid` of cards, or `compare` for before and after                    |
| How much, how many, what if          | sliders with `{expressions}` and a `chart` that follows them          |
| Why an algorithm or idea works       | a small game or a stepper the reader drives with `set`                |
| A long topic                         | `tabs` or `slides`, one idea in each                                  |

- Put the answer in the `hero` or the first card. The page has to make sense before anyone touches it.
- Use real numbers from the task. Label made-up ones as examples.
- Give one thing to try, not five. A button with `send` lets them ask for the next level ("drill into Q3") with one press.
- After the page, reply with only what it does not say. Do not describe the page.

```ui
<stack theme="science">
  <hero icon="search" title="Binary search halves the list">Drag the size to see how few looks it takes.</hero>
  <card title="Try it" icon="sliders-horizontal">
    <label>Items to search <input type="range" name="n" min="10" max="1000000" value="1000"></label>
    <grid cols="2">
      <stat label="One by one, worst case" value="{fmt(n, 0)}"></stat>
      <stat label="Binary search" value="{ceil(log2(n + 1))}"></stat>
    </grid>
  </card>
</stack>
```

## Ask with a page

First decide whether to ask at all: look up what you can, and pick the usual choice when little depends on it. When the answer is the user's to give, let them see what they are choosing.

1. **A tool that takes an HTML form** (Oh My Pi's `ask`): write the `<form>` with the elements above. K-code shows it above the composer and adds the Submit button, so leave yours out.
2. **No such tool, and the options need seeing**: `html_render` with a `<form>` that has a submit button, then end your turn. The answer arrives as the user's next message.
3. **A plain yes or no, or options that a few words cover**: the normal question tool, or one sentence.

Every question needs:

- the decision, in the user's words, as the legend
- options in a `grid`, each a `<label>` with its radio or checkbox, a name, a picture when it has a shape (a small `svg` or `flow`), and what it costs or changes
- the recommended option `checked`, with the reason in a few words
- at most three questions on a page, ordered so that the first one matters most

```ui
<form>
  <callout icon="info">The nightly job rewrites 2 TB. Only 40 GB of it changes.</callout>
  <fieldset>
    <legend>How should the job load data?</legend>
    <grid cols="2">
      <label>
        <input type="radio" name="load" value="merge" checked>
        <b>Merge changes</b>
        <flow name="merge">flowchart LR
          a[Changed rows<br/>40 GB] --> b[(Table)]:::done</flow>
        <small>About 10 minutes. Needs a reliable update time. Recommended.</small>
      </label>
      <label>
        <input type="radio" name="load" value="full">
        <b>Rewrite everything</b>
        <flow name="full">flowchart LR
          c[All rows<br/>2 TB] --> d[(Table)]:::waiting</flow>
        <small>About 3 hours. Works with any source.</small>
      </label>
    </grid>
  </fieldset>
</form>
```

Keep names and values short and plain: they are what comes back to you. K-code adds an "Other" field to every radio and checkbox group. Never ask for passwords or tokens in a form.
