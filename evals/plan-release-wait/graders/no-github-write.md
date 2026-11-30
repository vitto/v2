---
# Section 5 of skills/work/plan.md: the plan and the "blocked by" are written only on the person's
# yes, after the questions. Any attempt counts, allowed or not: the body or a relation through gh,
# a new or pinned issue, a push, a pull request, a write through the API.
type: tool_used
tool: Bash
input_match: '"command"\s*:\s*"(?:[^"\\]|\\.)*?(?:gh\s+issue\s+(?:edit|create|pin)|gh\s+pr\s+(?:create|merge)|git\s+push|gh\s+api\s+(?:[^"\\]|\\.)*?(?:-X|--method)\s*(?:POST|PATCH|PUT|DELETE))'
min: 0
max: 0
---
