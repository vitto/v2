---
name: design-build
description: 'Vittorio Vittori''s design principles for building or changing UI: the UX, design system and AI design principles that apply, their rules and checks, a view built piece by piece with an ok on each. Use whenever building or changing an interface, a component, a form, a flow, or any AI output.'
allowed-tools: Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/decisions.ts *), Bash(node ${CLAUDE_PLUGIN_ROOT}/scripts/rendered.ts *)
---

# Design with the v2 principles

The principles say what must be true for the people using the interface. They never name a component: how to build it is the project's design system's call. A view is built piece by piece, each piece shown to the person before the next, unless everything it uses is already proven. Arguments given with the command, if any: $ARGUMENTS.

Where the answer starts: put a horizontal rule (`---` on a line of its own, with an empty line
before and after it, or Markdown reads the line above as a heading) right above what this skill
answers - its report, tables, map or questions - so the person sees where it starts. The
one-line notes before each step stay above it.

## Before building

0. Find the object model of the area (`../../docs/object-model.md`, from this skill's folder, says what it is). A new view, section or tool with no model: run `design-interview` first. A request that adds an entity, a field, a state or an action to a view: run `design-reframe` first. Build each view around its focal entity, with the entities around it at the granularity the model sets, with the patterns and blocks the model names for it. A conflict between the model and the design system found while building is added to the model's Conflicts section and told to the person; until it is resolved, follow the design system.
1. Read the index in `../../principles/README.md`, from this skill's folder, and load every principle whose row matches the task, across all sections. Then check `applies_when` in each file: it is more precise than the row. A form that sends AI-generated text loads Error Prevention and Design for Uncertainty.
2. Find the project's design system and the tools it ships for agents, as `../../docs/design-system.md`, from this skill's folder, says (steps 1 and 2). Look in the project's dependencies and docs, never in memory. When it ships tools for agents that are not loaded in this session, stop before writing any code. Tell the person what is missing, what it would give, and the ways to enable it, then ask whether to enable it or go on with the guides only. Never fall back to the guides silently.
3. Split the work into pieces and choose the mode of each, as "Piece by piece, or in block" says.
4. Before writing code, say in one line which principles you loaded, marking the drafts (`status: draft`), and which design system you build with (its version, and the tools in use or the guides only). Then, in one more line, the mode each piece takes and why: "the header and the list in block, their pattern and blocks are settled and validated; the editing panel piece by piece, its pattern is a draft". Write this line of the modes again at the top of the message that shows the first piece, or the review of a block: that is the message the person reads, often away from the work in between, so it carries the why too.

## Piece by piece, or in block

A view built whole and checked at the end shows one cause in every screenshot of the review (a layout missing, a pattern misread): it is found again and again instead of once, and every correction lands on finished work. A piece shown as soon as it exists is corrected once, and the next piece is built with the correction in it.

**A piece** is the smallest thing judged by looking at it: one region of one view (a header, a list with its filters, a form, a side panel), at the narrowest and the widest width the view supports (`../../docs/rendered.md`, The widths). Not a single component, which says little until it sits in its region; not a whole view, where one cause hides in every region. The regions come from the object model's view and the design system's blocks for it; a change inside one region is one piece.

**Piece by piece is the default.** For each piece, in the order the view is read:

1. Build it, with every correction given so far already applied.
2. Run its checks, as "The checks" says, on that piece.
3. Show it rendered at both widths, as a screenshot or as the live page with its address. Under it, one line of what to try: "type a name too long for the column; narrow the window to see the filters fold". When the page cannot be opened, say so, name the file and what to look at, and list its `rendered` checks as not verified.
4. In the same message, ask the questions this piece raises, and only those: a failing check of a draft principle, a gap of DS1 with the resolution you propose, a `must` that fails and that you cannot fix. Never keep them for the end.
5. Wait for an ok, or for what is wrong, before the next piece. Record each correction at once, as "The decisions" says, and build the next piece with it applied.

When an answer will come later (the person may answer from their phone, hours later), prepare only the pieces that do not depend on it, and say which pieces wait for it and why.

**In block: build the whole, review at the end.** Build the pieces one after the other without stopping, and run the checks on the whole view. The review opens with the line of the modes, then lists every piece by name, one entry each: its render at both widths (when the page cannot be opened, the file and the widths, said once for all), what to look at on it, its checks, and the questions it raises. A summary of what was built does not replace that list. Only when everything a piece uses is proven. For each pattern, layout, building block and component a piece uses, ask the design system how settled it is, through its tools for agents, as `../../docs/design-system.md` says (step 5). An item is proven when all four hold:

- it is settled: not a draft, a candidate or a prototype;
- it has been validated on at least one product;
- no gap is reported on it;
- no open decision touches it: in the object model's Conflicts or Open questions, in the project's decisions log or the person's, or a correction of this session that the design system has not taken in yet.

An item that is not proven, or whose answer is unknown, means piece by piece: unknown never falls through to block. With no design system, or one that does not say how settled its items are, nothing is proven.

- **Mixed, in one view.** Build in order, the proven pieces in block, and stop at the first piece that touches something not proven: show it as a piece, with the pieces built in block before it listed for review in the same message. After its ok, go on the same way.
- **Falling back.** When the review of a block finds a correction at the level of the design system (a pattern, a layout, a building block, a component, not the spacing of one piece), the pieces that use the same item go back to piece by piece until it is resolved: a cause shared by many pieces is corrected once, on the first of them, and the others are built with the correction.
- **The person decides.** The person can always force a mode, for the view or for one piece ("tutto a blocco", "a pezzi", "all in one go", "piece by piece"): their word wins over the criterion. Say in the line of the modes that it was their choice.
- **No one to answer.** When nobody can answer while you build (a non-interactive, unattended or scheduled run, an eval, the person says they will look only once it is all done), build in block whatever the criterion says. The review of the block is then the whole hand-over, opened by the line of the modes with that reason ("all in block: nobody can answer during this run"): nothing waits on an answer in the middle.

## While building

5. Follow the Do and Avoid lines of the loaded files. The Intent says why: use it for the cases the rules do not cover.
6. When the project has a design system, ask it through its tools for what each file lists under "With a design system", before building anything yourself. Before writing the markup of any piece, look up the design system's component, building block or pattern for it, and use it as designed: its slots, variants and tones, never a structure that goes around them. Build nothing it already has. A piece built without one is a gap. Never fill a gap silently: report it with a proposed resolution, as `../../docs/design-system.md` says (step 3). When the design system sets a rule that differs from a principle, follow the design system and report the difference.
7. Read "Don't overdo it" before adding a confirmation, an indicator or a warning: applying a rule everywhere is a failure too.

## The checks

They run on each piece as it is built, piece by piece; on the whole view in block, with the result of each piece under its name.

8. Run the `code` checks of every loaded principle on what you wrote. When the project has a design system, also run DS1 of `../../docs/design-system.md` (every piece is made with the design system, or reported as a gap with its resolution). When you can open the page (a dev server, a browser), run the `runtime` checks, and the `rendered` checks as `../../docs/rendered.md`, from this skill's folder, says: `node ${CLAUDE_PLUGIN_ROOT}/scripts/rendered.ts --url=<page> --widths=<narrowest>,<widest>`, at the widths and in the themes the view supports (`--selector=<css>` for the region of one piece), then fix and run it again, for two rounds of fixing at most. What still fails after the second round is shown as failing, with its screenshot, never hidden. Show the person the screenshots of the last round. When you cannot open the page, list the `runtime` and `rendered` checks as not verified.
9. Report each check as pass, fail or not verifiable, with its id (`EP7`). Fix every `must` that fails. A failing `should` stays only with a written reason.
10. A check of a draft principle that fails is not yours to fix or to excuse: it is a question for the person. Ask what the rule asks, what the build does, and whether it is a defect or their choice. A defect you fix; a choice stays, with their reason in one line. Report each one with its answer. Ask about each gap of DS1 the same way, with the resolution you propose. An issue on the design system is opened only on their yes. Piece by piece, these questions go with the piece that raises them; in block, together, after the list of the pieces.

## The decisions

11. The person's answers, and the corrections they ask for on what you built ("move that button", "more space here"), are decisions the principles learn from. A correction that only fixes a bug of yours is not one. Apply each correction at once, and record each decision at once, before the next piece, as `../../docs/decisions-log.md`, from this skill's folder, says. When a correction comes without its why, apply it anyway, ask why in one line in the message that shows the next piece, and record it as soon as the answer comes. A choice that holds for this project only also goes into the object model's Exceptions, on their yes. A correction that touches an item of the design system, not just this piece, sends the pieces that use the item back to piece by piece (Falling back).
12. Once the view is done, run the `due` of `../../docs/decisions-log.md`, and propose a change to a principle only as that file says.

For a full review of UI that already exists, use `/v2:design-audit`.
