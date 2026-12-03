# The project's design system

The principles never name a component: how a piece is built is the call of the project's design system. So the design skills ask it before they build, judge or record anything. When the design system ships tools for agents, they ask it through those tools, which answer from the version installed in the project. A guide read by hand answers from whatever the agent remembers of it. This file says how `design-build`, `design-audit`, `design-reframe` and `design-interview` find the design system, how they make sure its tools are in the session, what they do with a piece it has nothing for, and how `design-build` asks it how settled what a piece uses is.

Why it exists: on 2026-11-24 a build went on with the guides alone, because the plugin of the design system was on the machine but not enabled for the project. It made a card, a tile and a badge by hand where the design system had components for them, and the person was not told.

## 1. Find it

Find it from the project, never from memory or from the conversation alone:

- the dependencies of the project's manifests (`package.json`, and those of its workspaces in a monorepo; the equivalent manifest in another ecosystem): a package of a design system, the company's or a public one;
- its docs and its instructions for agents (`CLAUDE.md`, `AGENTS.md`), when they name one;
- its own folder of shared components, when the design system lives in the project.

Then read what it ships for agents from the installed package and its docs, never guessed: an MCP server (a `bin` of the package, or a server its README documents), a Claude Code plugin and its skills, guides for agents. For example, the project depends on the design system's package, the package lists an MCP server among its `bin` entries, and its README names a Claude Code plugin and the skills it adds.

Say in one line which design system it is, its installed version and the tools it ships. When the project is the design system itself, its source and its docs give the answers, and the tools it ships are checked as below.

With no design system, the existing equivalents in the codebase are the system (Consistency Over Uniformity, With a design system), and DS1 does not apply.

## 2. Its tools in the session

A tool is loaded when it is in the session: the server's tools are in the list of tools, and the plugin's skills are in the list of skills. A deferred tool counts once the host's tool search finds it. A server or a plugin that is on the machine but not enabled for this project is not loaded.

When the design system ships tools for agents and they are not all loaded, stop:

- `design-build`: before writing any code;
- `design-audit`: before the checks;
- `design-interview` and `design-reframe`: before recording a pattern or a block by id.

Then tell the person three things:

- **What is missing**: the server, the plugin, and which skills.
- **What it would give**, as the design system's docs say. Typically: the components and their APIs in the installed version, the patterns and the building blocks by id, and a review or lint of what is written before it is saved.
- **How to enable it**, and who each way reaches:
  - **For the person, in every project**: the plugin at user scope (`claude plugin install <plugin>@<marketplace> --scope user`).
  - **For everyone on the project**: the project's committed `.claude/settings.json` (`--scope project`). It changes the repository, so it is the team's call.
  - **For the person, in this project only**: the personal `.claude/settings.local.json` (`--scope local`), which is never committed.

  A server alone, with no plugin, is added the same three ways (`claude mcp add --scope user|project|local`).

Then ask: enable it, and which way, or go on with the guides only. Wait for the answer. Nothing is enabled without the person's yes, because it changes their settings. A plugin or a server enabled now may load only in a new session: say so. The step is done once its tools are in the session.

Going on with the guides only is the person's choice, never a silent fallback. Read the guides and docs of the design system from the installed package (in `node_modules`, not from memory). Then say in the hand-over that the components were found by reading, not asked for through the tools.

A design system that ships no tools for agents has nothing to stop for: its docs and the codebase are the source.

## 3. A component for every piece

Before writing the markup of any piece of the UI (a card, a tile, a badge, a list, a header, an empty state, a field), ask the design system through its tools for a component, a building block or a pattern with that purpose. Use what it has as designed, with its own slots, variants and tones. Never build a structure that goes around them, such as:

- markup that looks like one of its components;
- a wrapper that restyles one;
- a component of the codebase that does the job of one of its own.

A piece built without one is a **gap**, never filled silently. Report each gap with three things, when the person sees the piece that has it (`design-build` piece by piece), or in the report (an audit, a build in block):

- **The piece**, and where it is (the file and the line).
- **What was asked** of the design system, and what it answered: nothing with that purpose, or something close that does not fit, and why.
- **The resolution proposed**, one of the three in the object model's Conflicts (`object-model.md`, section 8):
  - **The method adapts**: what the design system has is right, so the piece is rebuilt with it, and the request or the model changes.
  - **The design system changes**: a new id (a component, a block, a pattern) or a change to an existing one. It is proposed as an issue on the design system's repository, opened only on the person's yes.
  - **The product decides**: the piece stays in the product only, in the product's own pattern layer (the place the design system gives a product for its own patterns, when it has one), not as loose markup in a page.

Until the person chooses, the piece stays as close to the design system as it allows: its tokens, and its nearest component. A gap in a view that has an object model also goes to the model's Conflicts.

## 4. The check

**DS1** · must · code. Is every piece of the UI built or changed made with the design system's component, building block or pattern for its purpose, used as designed? Is every piece made without one reported as a gap with its proposed resolution?
Verify:

1. List the pieces that are not components of the design system: elements styled by hand, and components of the codebase that do the job of one of its own.
2. For each one, find the design system's answer. When it ships tools for agents, the answer comes through them. It comes from its guides only when the person chose to go on with the guides (step 2).
3. Find the gap in the report.

A piece with no component and no reported gap fails. So does an answer taken from the guides when the tools were missing and the person was not asked. A gap the person already resolved passes: an issue open on the design system, or a pattern in the product's own layer.

`design-build` runs DS1 on each piece it builds, or on the whole view when it builds in block, and `design-audit` runs it on its target. Without a design system, it does not apply.

## 5. How settled an item is

`design-build` builds a view in block, with one review at the end, only when everything a piece uses is proven; otherwise it builds piece by piece, each piece shown to the person before the next (its section "Piece by piece, or in block"). So, for each item a piece uses (a pattern, a layout, a building block, a component), it asks the design system how settled that item is: through its tools for agents, or from its docs when the person chose to go on with the guides (step 2). Four questions, each answered from what the design system publishes and the project records, never guessed:

- **Settled?** The status the design system gives the item: settled, or still a draft, a candidate, a proposal, an experiment, or markup marked as a prototype. Each design system names its stages its own way: read them from its docs, and the item's status from its tools.
- **Validated?** The products the item has been validated on, when the design system records them. At least one.
- **A gap?** A gap reported on the item: in the design system's answers, in its open issues when its tools list them, in this project's reports (step 3).
- **An open decision?** A decision touching the item that is still open: a conflict in the object model's Conflicts or a question in its Open questions, an entry of the project's decisions log (when it keeps one) or of the person's (`decisions-log.md`) that the design system has not taken in yet, such as a resolution proposed as an issue and not closed.

An item is **proven** when it is settled, validated on at least one product, with no gap and no open decision. An item with no answer to one of the four is **unknown**, and unknown is never proven: its pieces are built piece by piece. A design system that does not record how settled its items are, or where they were validated, proves nothing. `design-build` then builds every piece piece by piece, and says so once, in the line of the modes, with what the design system would need to publish for the block mode to switch on.
