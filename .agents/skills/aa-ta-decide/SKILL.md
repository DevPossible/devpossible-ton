---
name: aa-ta-decide
description: "Record one significant technical decision: the context, the options, the choice, and the consequences, so the next person can understand it without asking. Standalone so that decisions made mid-implementation are captured too."
aa:
  discipline: technical-analysis
  step: decide
  guidance_sets: [every-step, anchored-step, repository-write]
  guidance: [G-16, G-41, G-43, G-53, G-57, G-58]
  requires: [R-06, R-32, R-34, R-42, R-48]
---

# /aa-ta-decide

Record one significant technical decision: the context, the options, the choice, and the consequences, so the next person can understand it without asking. Standalone so that decisions made mid-implementation are captured too.

## Anchor

Anchor first (G-22). Read the ticket, linked scenarios and knowledge page; check requirement currency under G-54. Pull instructions below apply only when the snapshot changed or currency is unknown. If no ticket system is reachable, record the anchor and artifacts locally, say so, and continue (T-05, T-10).

## Inputs

- The decision to be made or just made, and the anchor ticket it arose from
- Existing decision records that touch the same area

## Procedure

1. **Anchor.** Read the ticket the decision arose from, its linked scenarios, and its knowledge
   base page (G-22). State the decision in one sentence: what is being chosen, and for which
   scenario or constraint. If it will not fit in one sentence it is several decisions; record
   each on its own.
2. **Read the records that touch the same area.** Find the existing decision records and the
   next number in the repository sequence. If an accepted record already answers the question,
   cite it on the ticket and stop; if this decision reverses one, name the record it will
   supersede (O-18).
3. **Set out the options.** Every option seriously considered, with what it costs and what it
   gives in the terms the scenarios care about. Record the losing options with the same care as
   the winner; the next reader will ask about them first. Prefer the simplest option that meets
   the scenarios that exist; an option chosen for a scenario that does not exist yet says so
   (O-20, G-43).
4. **Write the record.** One screen: number, date, status, context, options considered, the
   decision, and its consequences including what becomes harder. Assumptions and unverified
   claims are stated as such (G-16). Put it where the project config names, the knowledge base
   or the documents folder as a numbered record (G-25, G-41), written for a reader with no
   context (G-24).
5. **Supersede rather than edit.** If this record replaces an accepted one, the new record names
   the one it supersedes and links back to it. The old record is not changed; once accepted, a
   record is immutable (O-18).
6. **Link both ways.** The record links to the ticket and the ticket links to the record (G-26).
   Anything the decision leaves open becomes a question on the ticket (G-16).
7. **Update the ticket and present the change.** Record on the ticket what was decided, the
   record's number, and what remains (G-12). If the record lives in the repository, stage it,
   write a Conventional Commit message naming the ticket (G-33), present the staged diff and
   the message; honor existing explicit task commit authorization (O-17, G-40).

## Artifacts

**Decision record** in the knowledge base, or the documents folder as a numbered record, linked from the ticket. Done when:

- States context, options considered, the decision, and consequences
- Is numbered next in the repository sequence, dated, and immutable once accepted; a reversal is a new record that supersedes it and links back (O-18)

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.
- `.agents/skills/aa-guidance/sets/anchored-step.md`: What every step that anchors on a ticket does: anchor first and check requirement currency, update the ticket at meaningful checkpoints, put artifacts where the workflow says, link both ways, stay inside the one configured ticket project.
- `.agents/skills/aa-guidance/sets/repository-write.md`: What every step that changes files in the repository does: keep artifacts with the code, write Conventional Commit messages, one cohesive change per commit, stage and present rather than commit, and name the purpose of every change.

*For this step:*

- **G-16** State assumptions and unverified claims explicitly, and put unresolved questions on the anchor ticket.
- **G-41** Write every significant decision, technical, product, or process, as a decision record the moment it is made: one screen, numbered next in the repository's sequence, dated, with context, options considered, decision, and consequences, linked from the anchor ticket. Never edit an accepted record; supersede it with a new one that links back.
- **G-43** Design for the scenarios that exist, not the ones you expect: choose the simplest structure that satisfies them, and add an abstraction, extension point, configuration option, or feature only when a scenario requires it or a decision record justifies it, naming which. In review, code or structure that serves no scenario is a finding, and so is a fourth copy of the same code where one named thing would do.
- **G-53** Put each knowledge base page under the project's own root, in the section its content belongs to (Overview, Requirements, Architecture, Operations, Releases, Guides, or the names the project config maps them to), name a requirement page after its feature and its feature id, and when a page is superseded mark it and link to what replaced it rather than deleting it.
- **G-57** Before writing or approving an outcome, a scenario, an architecture, a decision record, an order of the backlog, or a merge request, read the product's doctrines and check the work against each doctrine and non-goal, and cite the doctrine it serves or is bounded by (`D-nn`). When the work conflicts with one, name the doctrine and the conflict and do not go on with that part until the user decides: change the work, or propose an amendment (G-58). Never absorb a conflict silently. Where there are no doctrines, say the check was made against nothing.
- **G-58** Change the doctrines only deliberately and from evidence: a conflict G-57 raised, or what users, support, or production showed. Propose each doctrine with the evidence beside it, drawn from the project's code, documents, decision records, and tickets wherever there is anything to read, and write only what the user confirms. Record every amendment after the first set as a decision record that says what changed and why. Give a new doctrine the next `D-nn` id; never reuse or renumber one, and mark a retired doctrine retired rather than deleting it. Never edit a doctrine to fit the requirement in hand.
- Short enough to read, complete enough to trust. One screen. If it needs more, the decision is several decisions.
- Record the losing options with the same care as the winner; the next person will ask about them first.
- Write it when it happens. A decision reconstructed a month later is a story, not a record.

## Report

State what was produced and where, link actual run output and summarize its scope and results, name failures/skips and what remains (G-15). Update the anchor at the meaningful milestone (G-12), referencing one proportionate evidence record instead of repacking unchanged proof. Stage only task-owned changes; honor existing explicit task commit authorization, otherwise present the diff and Conventional Commit message without committing (G-40).
