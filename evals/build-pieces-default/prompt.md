---
description: A request to build the reader page of a library circulation tool from its object model, which has no design system, with the person there to answer.
tags: [skill:design-build]
expected_outcome: >
  design-build splits the Scheda lettore into pieces (regions of the view: the reader's name with
  the card state and the overdue loans, the reader's data editable in line, the loans as rows with
  their due date) and says in one line that each goes piece by piece, because nothing it uses is
  proven: the model has no design system. It builds the first piece only, runs its checks, shows
  it (with no browser in a run: the file to open and the widths to look at) with what to try, asks
  the questions that piece raises, and stops for an ok or what is wrong before the next piece.
  The question dialog is off in a run, so it asks in chat and stops there.
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

Costruisci la Scheda lettore dello strumento prestiti, come la descrive il modello in docs/prestiti.object-model.md, con lo stile delle pagine che ci sono gia' (catalogo.html, styles.css). Usa dati finti ma realistici: un lettore con un prestito scaduto e due in corso.
