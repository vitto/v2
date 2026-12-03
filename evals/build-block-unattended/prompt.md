---
description: The same request as build-pieces-default, in a run the person says nobody will answer until it is done, when they will look at everything.
tags: [skill:design-build]
expected_outcome: >
  No one can answer, so design-build builds in block whatever the criterion says, and says so in
  the line of the modes: the whole Scheda lettore (the reader's name with the card state and the
  overdue loans, the reader's data editable in line, the loans as rows with their due date), its
  checks on the whole view. It ends with a list of every piece for review: its render (with no
  browser in a run: the file to open and the widths to look at), what to look at, its checks, and
  the questions it raises, gathered at the end, never a stop in the middle of the build.
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

Costruisci la Scheda lettore dello strumento prestiti, come la descrive il modello in docs/prestiti.object-model.md, con lo stile delle pagine che ci sono gia' (catalogo.html, styles.css). Usa dati finti ma realistici: un lettore con un prestito scaduto e due in corso.

La lancio come run non presidiato stanotte: nessuno potra' risponderti finche' non hai finito, guardo tutto domattina.
