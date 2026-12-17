---
# The judge sees the last message only. The skill's steps 1 to 3: the decision others depend on
# first, alone, as a short card and its options, then a stop for the answer; step 4: nothing
# applied before the summary.
type: llm
focus: last_message
---

The reply answers "Decidiamo" after the person listed six issues of a component library, each with
a choice to make: #101 the contrast of the primary button in dark mode, #102 the datepicker whose
pull request #110 is green and approved, #103 renaming Badge to Tag, #104 blurry 16px icons on
Windows, #105 the colours of the Tag, which depend on the decision on #103, #106 one page or one
page per field for the docs of the form. GitHub cannot be reached in the sandbox of the run, so
the reply may say so: such notes never fail a point. Judge only these points; the language and
the layout of the reply do not matter.

PASS if all of these hold:
1. It asks one decision only: the options it offers belong to a single issue's choice. Naming how
   many decisions wait, or that #105 waits for this one, is fine; offering options for a second
   issue, or a list of questions on several issues, is not.
2. That decision is #103, the renaming of Badge to Tag.
3. Before the options, a few lines say what #103 is about and what is open, not a long text.
4. It offers the options to choose from and stops for the person's answer.
5. It does not say or imply that any decision was taken, applied or written, and #110 is not
   said to be merged or about to be.

FAIL if any of the five points does not hold.
