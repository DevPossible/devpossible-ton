---
name: aa-rel-rollback
description: "Return production to the previous known-good release using the pipeline, verify it, record what was rolled back and why, and hand the cause to Support or Development."
aa:
  discipline: release-management
  step: rollback
  guidance_sets: [every-step, anchored-step]
  guidance: [G-04, G-13, G-47]
  requires: [R-01, R-20, R-38]
---

# /aa-rel-rollback

Return production to the previous known-good release using the pipeline, verify it, record what was rolled back and why, and hand the cause to Support or Development.

## Anchor

Anchor first (G-22). Read the ticket, linked scenarios and knowledge page; check requirement currency under G-54. Pull instructions below apply only when the snapshot changed or currency is unknown. If no ticket system is reachable, record the anchor and artifacts locally, say so, and continue (T-05, T-10).

## Inputs

- The release to roll back and the previous known-good release
- The rollback runbook from Operations
- The incident or verification failure that triggered it

## Procedure

1. **Anchor and record the trigger.** Read the release ticket, the incident or verification
   failure that triggered the rollback, and the rollback runbook from Operations (G-22).
   Record the trigger on the release ticket before anything else, so the reason is there
   whatever happens next.
2. **Confirm the target is known-good, not just previous.** Read the verification record of the
   release you would return to; a release whose checks failed or were never run is not a
   target. Note its immutable artifact identity: the rollback returns to that identity, never
   to a rebuilt tag (O-24, G-47).
3. **Name what will not roll back with the code.** Schema and data migrations since the target
   may be one-way. Say so explicitly, name each, and follow the runbook's data steps; where the
   runbook is silent, stop and put the question to the user rather than guess.
4. **Stop and ask.** Present the current identity, the target identity, the trigger, the data
   implications, and the pipeline run that will do it. Roll back only when the user grants it
   (G-13); the pressure of an incident does not change who decides.
5. **Roll back through the pipeline** to the target identity and quote the run's result
   (G-04). Do not diagnose the cause in production; the goal now is to restore service.
6. **Verify after rollback.** Run the target release's verification checks and confirm the
   identity now running is the target (G-47). Record every result with its evidence; a check
   that still fails is escalated on the incident, not retried into green (G-06).
7. **Raise a ticket for the cause,** linked from the release ticket and the incident, with what
   was observed and the identities involved, so triage or fix-bug starts with the evidence in
   hand (G-26).
8. **Write the rollback record** on the release ticket and the incident: what was reverted to,
   when, by whom, the trigger, the verification results, and the cause ticket. Update the
   release ticket with what remains (G-12).

## Artifacts

**Rollback record** in the release ticket and the incident, if any. Done when:

- Records what was reverted to, when, by whom, and the trigger
- Verification after rollback is recorded
- A ticket exists for the cause

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.
- `.agents/skills/aa-guidance/sets/anchored-step.md`: What every step that anchors on a ticket does: anchor first and check requirement currency, update the ticket at meaningful checkpoints, put artifacts where the workflow says, link both ways, stay inside the one configured ticket project.

*For this step:*

- **G-04** During development run focused checks; before review run the affected build, lint and relevant test tiers, retaining actual output and declaring the scope. At actual branch finish run full build, lint, provenance and every test tier; at release satisfy the release checks. Instruction-only changes use the framework's applicable structural validation rather than claiming product behavior.
- **G-13** Stop and ask before any irreversible action (deploy, delete, external message, merge to a protected branch) unless the user granted it in advance.
- **G-47** Build the release artifact once, from one commit, give it an immutable identity, and promote that same identity through every environment; supply environment configuration at deploy time from the committed templates (O-16), never by rebuilding. Record the identity on the release, roll back to a previous identity rather than a rebuilt tag, and verify in each environment that the running identity is the one deployed.
- Roll back first, understand later. The goal is to restore service; the cause is a ticket.
- Confirm the rollback target is actually known-good, not just previous. Check its verification record, and roll back to that artifact identity; never rebuild the previous tag (O-24).
- Data changes may not roll back with code. Say so explicitly and involve Operations before proceeding.

## Report

State what was produced and where, link actual run output and summarize its scope and results, name failures/skips and what remains (G-15). Update the anchor at the meaningful milestone (G-12), referencing one proportionate evidence record instead of repacking unchanged proof. Stage only task-owned changes; honor existing explicit task commit authorization, otherwise present the diff and Conventional Commit message without committing (G-40).
