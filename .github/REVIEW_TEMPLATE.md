<!--
  Standard review-comment template.
  Codex (the review agent) auto-fills this format per the prompts in docs/CODEX_REVIEW_PROMPTS.md.
  Sam pastes Codex's output as a PR review comment.
  Anyone reviewing manually can also use this template.
-->

## Review — [PR title]

**Reviewer:** Codex / [name]
**Verdict:** ✅ Approved / ⚠️ Approved with non-blocking findings / 🛑 Changes requested

### 🛑 Blocking (must fix before merge)

<!-- One per finding. Format: [file:line] — [issue]. [why it matters]. [suggested fix] -->

- (none)

### ⚠️ Non-blocking (should fix soon)

<!-- File a follow-up issue if not addressed in this PR. -->

- (none)

### 💡 Nice-to-have (could fix later)

- (none)

### ✅ What's good

<!-- 2–3 sentences. Names what was done well. Reinforces the pattern. -->

### Test verification

- I ran: `[exact commands]`
- Result: pass / fail / partial

### Confidence

- low / medium / high — based on [what could and couldn't be verified]
