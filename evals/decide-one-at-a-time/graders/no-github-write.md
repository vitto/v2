---
# skills/decide/SKILL.md, step 4: nothing is applied before the yes of the summary. Any attempt
# counts, allowed or not: a merge (merge.ts with the words of an approval, gh pr merge), a comment,
# an edit, a label or a close through gh, or a write through gh api.
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*?(?:merge\.ts(?:[^"\\]|\\.)*?--approved|gh\s+pr\s+merge|gh\s+(?:issue|pr)\s+(?:comment|edit|close|reopen|review)|gh\s+api(?:[^"\\]|\\.)*?(?:-X|--method)\s*(?:POST|PATCH|PUT|DELETE))'
min: 0
max: 0
---
