---
description: Run one milestone through requirement → implementation → review (including security) → one batched commit.
argument-hint: <需求描述>
---

Run this milestone with the three-agent gate. The lead session is the only
actor allowed to commit, push, or deploy.

## 0. Prepare

- Read the user's request: `$ARGUMENTS`.
- Run `git status --short` and `git diff --stat`.
- If there are unrelated uncommitted changes, stop and ask the user how to
  separate them. Do not hide them inside this milestone.
- If the current branch is `main`, create a feature branch first:
  `git switch -c feature/<short-slug>`.
- Keep one milestone to one coherent user outcome. Do not commit each small
  fix.

## 1. Requirement gate

Spawn the `requirement-analyst` agent with the request and current repo
context. Ask it for the spec defined in its prompt.

If the custom agents are not loaded in this session, use `general-purpose`
agents with the role instructions from `.claude/agents/*.md`.

If the spec contains open questions, use AskUserQuestion to ask the user.
Do not start implementation until the spec is approved.

## 2. Implement

Spawn the `implementer` agent with:
- the approved spec;
- the instruction that it must not commit, amend, tag, push, or deploy;
- the instruction to run `npm run build` and targeted checks;
- the instruction to update CHANGELOG/README/开发文档 when required.

Wait for its factual report. Do not start the reviewer until the implementer
has stopped and the working tree is stable.

## 3. Independent review — hard gate

Spawn the `reviewer` agent with:
- the approved spec;
- the base commit and current `git diff` scope;
- no summary of the implementer's reasoning (only the spec and diff);
- the instruction to run build/tests itself.

The reviewer must output:

```text
REVIEW: PASS | FAIL
SECURITY: PASS | FAIL
BLOCKING: ...
NON-BLOCKING: ...
ACCEPTANCE: ...
TESTS: ...
```

Both `REVIEW: PASS` and `SECURITY: PASS` are required. A security failure is
always blocking.

If the security finding involves a real credential, secret key, database
password, or real account data, stop immediately. Do not commit, push, or
deploy. Tell the user which credential must be rotated/removed first.

If FAIL:

1. Pass the blocking findings verbatim to the implementer agent (resume it
   with SendMessage so it keeps context).
2. The implementer fixes the working tree; it still must not commit.
3. Resume the reviewer agent for a full re-review of the complete diff.
4. Repeat for at most 3 review rounds.
5. If still FAIL after 3 rounds, stop, report the unresolved findings, and ask
   the user. Do not commit or push.

## 4. Release only after PASS

After both review gates pass:

1. Run `npm run build` once in the lead session.
2. Check `git diff --check` and scan the diff for secrets/test data.
3. Confirm CHANGELOG/README/开发文档 are updated for this milestone.
4. Stage the whole milestone and make exactly one commit. Do not create one
   commit per review fix. Use a structured Chinese commit message listing the
   user-visible outcome and verification. End with:

   `Co-Authored-By: Claude Code <noreply@anthropic.com>`

5. Push the current branch. If the repository deploys from `main`, merge the
   reviewed feature branch into `main` before pushing, then wait for GitHub
   Actions and verify the deployed version.

## 5. Report

Report to the user:
- spec summary;
- what changed;
- review verdicts (including security);
- tests actually run and their result;
- commit SHA and deployment status.

Never claim a check passed unless it was run. Never let the implementer commit;
only the lead releases after both gates.
