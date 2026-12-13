---
name: aa-sup-triage
description: "Take an incoming incident, defect report, or request and turn it into a ticket with the right type, severity, priority, and owner, or link it to the existing ticket it duplicates."
aa:
  discipline: support
  step: triage
  guidance_sets: [every-step, anchored-step]
  guidance: [G-16, G-52]
  requires: [R-41, R-43]
---

# /aa-sup-triage

Take an incoming incident, defect report, or request and turn it into a ticket with the right type, severity, priority, and owner, or link it to the existing ticket it duplicates.

## Anchor

A ticket is optional here. When one is given, read it and its page and pull the feature pages it links to first (G-22, G-54) and write the outcome back to it; when none is, produce the artifacts locally and say so.

## Inputs

- The incoming report from whatever channel the project uses
- Existing open tickets and known issues
- The project's severity and priority definitions

## Procedure

1. **Anchor.** With a ticket (a report already raised), read it, its linked scenarios, and its
   page first (G-22) and write the triage back to it; without one, read the incoming report from
   whatever channel the project uses, and the ticket this step creates in the configured ticket
   project is the anchor (G-27). If no ticket system is in scope, write the triaged record
   locally and say so. Read the project's severity and priority definitions before judging
   either.
2. **Search for duplicates by symptom**, not by the reporter's title: the error text, the
   affected component, the environment, the behaviour, across open tickets and known issues.
   Record which searches were run and what they returned. If the report duplicates an existing
   ticket, link it there, add anything new the report says, and stop; no second ticket is
   created.
3. **Check it has enough to act on**: environment, steps to reproduce, expected, actual, and
   impact. Whatever is missing is asked for once, precisely, as questions on the ticket returned
   to the reporter (G-16); the ticket is not marked triaged while a question that blocks
   reproduction is open.
4. **Set the type** per the project's definitions: incident, defect, or request. The type says
   which step picks it up next: respond-incident, fix-bug, or refine-ticket.
5. **Set severity from impact**, per the project's definitions: which scenario is broken, for
   whom, whether there is a workaround, with the evidence written beside it. A loud reporter
   does not set it; where the impact cannot be verified, the severity is recorded as an
   assumption (G-16).
6. **Set priority as order** relative to the other open tickets, per the project's definitions,
   with one sentence saying why. Priority is not severity restated; a low-severity defect in the
   scenario being released this week may outrank a high-severity one nobody can reach.
7. **Assign an owner** who will act next, which may be the person running this step (T-13), and
   link the ticket to the scenario it violates, the incident it belongs to, or the release it
   arrived with, where those exist (G-26). If the report belongs to a ticket in another project,
   create or use one in this project and link the two (G-27, O-09).
8. **Update the ticket** with the type, severity, priority, owner, the duplicate search and its
   result, and any open questions (G-12). If the record was written locally because no ticket
   system was in scope, stage it and present it; honor existing explicit task commit authorization
   (O-17, G-40). Then report.

## Artifacts

**Triaged ticket** in the ticket system. Done when:

- Has a type, severity, priority, and owner, each per the project's definitions
- Has enough to act on: environment, steps, expected, actual, impact
- Duplicates are linked, not created

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.
- `.agents/skills/aa-guidance/sets/anchored-step.md`: What every step that anchors on a ticket does: anchor first and check requirement currency, update the ticket at meaningful checkpoints, put artifacts where the workflow says, link both ways, stay inside the one configured ticket project.

*For this step:*

- **G-16** State assumptions and unverified claims explicitly, and put unresolved questions on the anchor ticket.
- **G-52** Create every ticket as one of the five kinds, in the ticket system's name for it from the project config: an epic for an outcome, a story for one behaviour a user can observe with its scenarios, a task for a buildable piece of a story's plan, a bug for behaviour that contradicts a scenario, a spike for a time-boxed question; link each to its parent (task to story, story to epic).
- Severity is impact, priority is order. Do not let a loud reporter set either.
- Ask for what is missing once, precisely. A ticket that cannot be reproduced from its content goes back with the exact questions.
- Check for duplicates before creating. Search by symptom, not by the reporter's title.

## Report

State what was produced and where, link actual run output and summarize its scope and results, name failures/skips and what remains (G-15). Update the anchor at the meaningful milestone (G-12), referencing one proportionate evidence record instead of repacking unchanged proof. Stage only task-owned changes; honor existing explicit task commit authorization, otherwise present the diff and Conventional Commit message without committing (G-40).
