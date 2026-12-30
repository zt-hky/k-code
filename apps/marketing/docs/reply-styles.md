A reply style changes how chat draws what an agent did. Each turn shows what the agent said it was doing, then the steps it ran, with their durations. Click a step for its details, or the time for the full log.

Pick a style under **Settings → Chat → Reply style** in the web and desktop apps, or **Settings → Appearance → Reply style** on mobile.

Steps are grouped into phases such as **Explored**, **Edited**, **Ran commands** and **Used subagents**. A long turn opens on its last phases, and a button above them shows the rest.

## Timeline

Timeline is the default. A line joins the phases of the work.

![A turn drawn in the Timeline style](shots/reply-timeline.png)

## Cards

Cards frames each edit, subagent and failure.

![A turn drawn in the Cards style](shots/reply-cards.png)

## Trace

Trace adds a bar to each step that shows when in the turn it ran and for how long.

![A turn drawn in the Trace style](shots/reply-trace.png)

## Classic

Classic folds the steps behind one line.

![A turn drawn in the Classic style](shots/reply-classic.png)

## Related settings

The style applies when **Tool calls in chat** is set to **Show all**. **Hide successful** keeps failures, and **Zen** shows only final answers. Approvals, questions and errors always show. To read every step in full, turn on [full transcript](/docs/features/full-transcript/). See also [Activity log](/docs/features/activity-log/).
