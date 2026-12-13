---
name: aa-sec-threat-model
description: "Work through what could go wrong with the architecture from an attacker's view, decide which threats matter, and turn each mitigation into a security requirement as a scenario and a ticket."
aa:
  discipline: security
  step: threat-model
  guidance_sets: [every-step, anchored-step, repository-write]
  guidance: [G-16, G-18, G-19, G-41]
  requires: [R-16, R-32]
---

# /aa-sec-threat-model

Work through what could go wrong with the architecture from an attacker's view, decide which threats matter, and turn each mitigation into a security requirement as a scenario and a ticket.

## Anchor

Anchor first (G-22). Read the ticket, linked scenarios and knowledge page; check requirement currency under G-54. Pull instructions below apply only when the snapshot changed or currency is unknown. If no ticket system is reachable, record the anchor and artifacts locally, say so, and continue (T-05, T-10).

## Inputs

- The system architecture and technology stack document
- The feature pages the epic links to, pulled as feature files, for data flows and trust boundaries
- Organisational security standards from the enterprise scope, if any

## Procedure

**Use a separate context when explicitly authorized** (G-63, decision record 0021). If this
assignment authorizes the harness to run the `aa-sec` subagent, give it steps 2 to 4 (follow the data, enumerate the threats,
rate and decide), with the epic, its page, and the system architecture, and write what it returns as
the threat model in step 5, saying the findings came from the agent. Otherwise do those steps
yourself, treating every boundary as an attacker would.
Installed agents alone grant no delegation authority. Label a fallback as self-review and
never substitute it for independent acceptance that the project requires.

1. **Anchor and pull.** Read the epic and pull the feature pages it links to: their Approved
   scenarios into the features folder, and the page versions recorded on the epic (G-54). For a
   documents-folder knowledge base run `scripts/aa-sdlc/Sync-FeatureFiles.ps1 -KnowledgeRoot
   <folder> -FeaturesRoot <features>`; otherwise read each page and convert it with
   `ConvertFrom-FeaturePage` from `scripts/aa-sdlc/AaFeatures.psm1`. Read the epic's knowledge
   base page, the system architecture, the technology stack document, and the pulled feature
   files (G-22), and note any organisational security standards in scope. Where the architecture
   does not show a boundary or a data flow that the scenarios imply, record the gap as a question
   on the epic (G-16) and model what is known.
2. **Follow the data.** List the assets worth protecting, starting from what is valuable, and
   trace how each moves through the architecture: every trust boundary it crosses, every store
   it rests in, every integration it passes through. This list is what the model must cover; a
   boundary not on it is a boundary not considered.
3. **Enumerate the threats at each boundary.** For every boundary and flow, work through what an
   attacker could do: impersonate, tamper, disclose, deny service, escalate, repudiate. Record
   each threat against the boundary it applies to, in language a reader outside this session
   can follow (G-24).
4. **Rate and decide.** Every threat gets a rating from impact and likelihood and one decision:
   mitigate, accept, or transfer, with the reason. An accepted risk names its owner; an
   unmentioned risk is a surprise. Each decision that sets the system's security posture is a
   decision record, numbered next in the sequence and dated (O-18, G-41).
5. **Write the threat model** in the knowledge base: assets, boundaries and flows, threats with
   their rating and decision, and the decision records it cites. Link it from the epic and link
   back (G-26).
6. **Turn every mitigation into a scenario on a feature page.** Write each as a testable Draft
   scenario on the feature page it belongs to, under the project's own knowledge root, or on a
   new page in the Requirements section where none fits (G-53, G-55): a given, a hostile action,
   and an observable outcome such as a rejected request and a logged event. "Validate input" is
   not a requirement. Leave the id cell empty and assign ids on the page (G-49); for a
   documents-folder knowledge base run `scripts/aa-sdlc/Add-FeatureId.ps1 -KnowledgeRoot
   <folder>`. Tag each scenario with its ticket and link the ticket to the page (G-19). Never
   write the feature file by hand; the scenario reaches the repository when the page's owner
   approves it and the page is pulled (G-18).
7. **Raise a ticket for each mitigation** in the configured ticket project, as a child of the
   epic, linked to its scenario (G-27, G-26). Each is something a person or an agent can build
   and a test can verify.
8. **Update the epic and present the change.** Record on the epic what was produced, the tickets
   raised, the risks accepted, the scenarios awaiting approval, and what remains (G-12). Stage
   the changed pages where the knowledge base is the documents folder and any decision records
   that live in the repository, write a Conventional Commit message naming the epic (G-33),
   present the staged diff and the message; honor existing explicit task commit authorization (O-17, G-40).

## Artifacts

**Threat model** in the knowledge base, linked from the epic. Done when:

- Every trust boundary and data flow in the architecture is considered
- Every threat is rated and has a decision: mitigate, accept, or transfer, with a reason

**Security requirements** in the feature pages in the knowledge base as scenarios, and the backlog as tickets. Done when:

- Every mitigation is a scenario a test can verify and a ticket someone can build

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.
- `.agents/skills/aa-guidance/sets/anchored-step.md`: What every step that anchors on a ticket does: anchor first and check requirement currency, update the ticket at meaningful checkpoints, put artifacts where the workflow says, link both ways, stay inside the one configured ticket project.
- `.agents/skills/aa-guidance/sets/repository-write.md`: What every step that changes files in the repository does: keep artifacts with the code, write Conventional Commit messages, one cohesive change per commit, stage and present rather than commit, and name the purpose of every change.

*For this step:*

- **G-16** State assumptions and unverified claims explicitly, and put unresolved questions on the anchor ticket.
- **G-18** Change a requirement on its feature page in the knowledge base, under the ticket that asks for it, then pull the page into the repository. Never edit a feature file by hand; a change found while building is converted to the page format and proposed on the page for its owner to approve.
- **G-19** Tag every Approved scenario on its feature page with the ticket that asked for it, and link the ticket to the page and the scenario ids.
- **G-41** Write every significant decision, technical, product, or process, as a decision record the moment it is made: one screen, numbered next in the repository's sequence, dated, with context, options considered, decision, and consequences, linked from the anchor ticket. Never edit an accepted record; supersede it with a new one that links back.
- Follow the data. Start from what is valuable and trace how it moves; threats appear at every boundary it crosses.
- Accept explicitly. An accepted risk with a named owner and a reason is a decision; an unmentioned risk is a surprise.
- Make mitigations testable. "Validate input" is not a requirement; "Given a payload over the size limit, then the request is rejected with a logged event" is.

## Report

State what was produced and where, link actual run output and summarize its scope and results, name failures/skips and what remains (G-15). Update the anchor at the meaningful milestone (G-12), referencing one proportionate evidence record instead of repacking unchanged proof. Stage only task-owned changes; honor existing explicit task commit authorization, otherwise present the diff and Conventional Commit message without committing (G-40).
