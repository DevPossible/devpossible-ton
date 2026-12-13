---
name: aa-fw-init
description: Bootstrap a project inside the agent. Run health, then work through the unmet requirements that need judgement, fixing each with the user's consent, asking for the ticket project and knowledge base and finding a connector for them, listing what cannot be fixed with its remedy, and running health again.
aa:
  discipline: framework
  step: init
  guidance_sets: [every-step]
  guidance: [G-13, G-50, G-58]
  requires: [R-07, R-14, R-15, R-41, R-42, R-43, R-44, R-45, R-48]
---

# /aa-fw-init

`aa init` on the command line lays down files. This command does the part that needs
judgement or a conversation: the ticket project and knowledge base, the stack and the tools it
needs on this machine, the technologies with no skill in scope, the conventions the project
already has under other names. It proposes, acts only with consent, and never chooses a tool for the
project (T-01, T-06).

## Precondition

A repository. If `aa init` has not been run here, say so and run the equivalent of what it lays
down as the first proposals (config, folders, root script stubs), with consent.

## Procedure

1. **Run `/aa-fw-health` first** and work only from its report. Every unmet requirement it
   lists is a candidate; nothing it reports as met or not applicable is touched.
2. **Ask for the ticket project and knowledge base** if the project config does not name them
   (R-22, R-03). Ask in plain words: "Which ticket project does this repository belong to?" and
   "Where is its knowledge base?" Accept whatever the user gives: a name, a key, a URL.
   - When the answer names a system, search the agent's own scope for a skill, MCP server, or
     CLI for that system (T-05). Do not name any system the user did not name.
   - If one is in scope and usable, use it to confirm the project or space exists and record
     the key and URL in the project config.
   - If one is in scope but not authorised for that site, say exactly that, record the mapping
     anyway, and note that health will report R-02 or R-03 unmet until it is authorised.
   - If nothing is in scope, say so and offer to install one: list the connectors available for
     that system (a server the agent can load, or a command line tool), and the user chooses.
     With consent, install and configure the chosen one for this harness, record it under
     `tools` in the project config as the ticket or knowledge connector, tell the user exactly
     what they must do to authorise it, and probe R-02 or R-03 again. If they decline, record
     the mapping anyway and name the remedy. The mapping is never blocked on the connector (T-10).
   - If the user asks for a new ticket project, create it with consent and configure it as step
     3 describes before reporting it ready.
   - Ask whether the ticket project and the knowledge base serve other projects, products,
     repositories, or teams (T-14, G-55). Where the ticket project is shared, agree with the
     user a query in the ticket system's own language that selects this project's tickets,
     confirm through the connector what it selects, and record it as
     `conventions.ticket.filter`.
   - Ask for the project's own root page in the knowledge base, or offer to create one with
     consent, and record it as `conventions.knowledge.root`. In a space shared with others the
     root is the project's page, never the space itself.
   - Where no knowledge base is in scope and the user declines a connector, offer the documents
     folder's knowledge folder as the knowledge base (R-03). With consent, create
     `docs/knowledge/Requirements/` if `aa init` did not, record the folder as
     `conventions.knowledge.root`, and record in the development environment configuration
     that it is the knowledge base. Say that its pages are in the knowledge base's own format,
     so moving to a knowledge base later is an upload of those pages.
3. **Check the ticket project now, before anything else** (O-26, R-41, R-43). As soon as a
   connector reaches the project, read its issue types, its workflow states and the moves
   between them, the parent links it allows, and its board. A project that cannot carry the life
   cycle otherwise surfaces hours later, in the middle of another step's work. Then:
   - Propose how each framework kind and state maps to the project's names (R-41), for the user
     to confirm, and record the mapping in the project config.
   - Check the project can carry the life cycle (R-43): seven distinct workflow states for the
     seven life-cycle states, with no two sharing one; a move from each state to the next and
     from In review back to In progress; an epic able to parent a story and a story a task; and,
     where the project has a board, a place on it for every mapped state. A new project's
     default workflow usually has too few states.
   - Propose each missing state, move, parent link, or board place as one line, naming the step
     that would stumble without it. With consent, make the change through the connector where
     the user may administer the project and the workflow and board are this project's alone.
     Where they may not, or the workflow or board is shared with others, change nothing without
     its owner's consent (T-14, G-55): list the changes for the workflow's owner or the
     project's administrator in the ticket system's own words and record what could be mapped.
   - Probe R-41 and R-43 again and say whether the project is ready. Recommend no discipline
     step while either is unmet, unless the user accepts the gap.
4. **Propose each fixable unmet requirement** as one line: what it creates or changes, and why
   (the requirement id and what depends on it). Batch trivial fixes such as folders and stubs
   into one proposal. Perform a fix only after the user agrees (G-13).
5. **Establish the stack, and survey the user where it cannot be inferred** (R-44). Read the
   repository: project files, lock files, source by language, the pipeline configuration. When
   it settles the stack, state it and ask the user to confirm. When the repository is blank or
   leaves the stack open, ask, in one short survey, only what the repository does not answer:
   what is being built and for whom; the languages and frameworks, at which versions; the
   platforms it runs on and where it is deployed; the pipeline system that builds it; and
   whether it runs in containers locally. Record the answers in the project config, so a later
   run and `/aa-fw-health` read the stack from there until code exists.
6. **Choose, record, and install the tools** (O-11, O-21, R-44, R-45). Work through each
   category the framework and the stack prescribe: the shell for the root scripts, the source
   control client, and for each language the build toolchain, the package manager, the
   formatter, and the static analyser, then the tool that runs the feature files, and a
   container runtime when the project uses one. For each category:
   - Propose what is already in the project's scope or recommended by a tech-stack plugin, with
     a line on each; the user chooses (T-01). A static analyser needs a rule set as well as the
     tool: offer `/aa-dev-setup-environment` to choose one from a published baseline (G-50). If
     they choose nothing, record that no tool is known for the category in the development
     environment configuration, so health reports it as not applicable.
   - Record the choice under `tools` in the project config: its category, the language it
     serves, the minimum version, the command that prints its version, and the command that
     installs it on each platform through that platform's package manager.
   - Add its install to the root `initialize` script, so every fresh clone gets the same tools
     the same way (O-06, R-19).
   - Run its check. If it is missing or too old on this machine, propose the install command as
     one line and run it only with consent, then check it again.
7. **Match the knowledge base to the framework** (O-27, T-14). Read the pages under the
   project's root, not the whole space, and offer to create any of the six sections that is
   missing beneath the root, or to map it to an existing page under the root (R-42); create
   nothing without consent, and never move, rename, or restructure a page outside the root.
8. **Move requirements that exist only as feature files onto pages** (T-12, R-46). Where the
   repository's requirements were written as feature files before this project used pages, the
   files carry no provenance header and no page is their source. Offer, with consent, to seed
   the pages from them with `scripts/aa-sdlc/ConvertTo-KnowledgePages.ps1`; to upload the
   pages under the root's Requirements section, or keep them in the documents folder's
   knowledge folder where that is the knowledge base; to link each story to the pages its
   scenarios came from; and to pull the feature files back from the pages so each carries its
   provenance header. Then run `scripts/aa-sdlc/Test-FeatureProvenance.ps1` over the features
   folder and quote the result. If the user declines, leave the files as they are and list
   R-46 as unmet.
9. **For a technology with no skill in scope**, name the technology and list the tech-stack
   plugins that would cover it; the user chooses (R-13).
10. **Map before you create.** If the repository already has an equivalent of a conventional
    folder or script under another name, propose the mapping in the project config rather than
    a second copy (O-05).
11. **Leave stubs honest.** A root script stub says in its first lines exactly what it must do
    when filled in, and exits non-zero until it is.
12. **List what cannot be fixed here** with the requirement, what depends on it, and the remedy
    the user must perform outside the agent. Do not attempt those.
13. **Run `/aa-fw-health` again** and report what changed and what remains, requirement by
    requirement.
14. **Stage and present.** Stage every file you created or changed as one change set and present
    the summary with a Conventional Commit message such as `chore(aa): bootstrap the project`.
    honor existing explicit task commit authorization (O-17, G-40). No attribution trailers.

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.

*For this step:*

- **G-13** Stop and ask before any irreversible action (deploy, delete, external message, merge to a protected branch) unless the user granted it in advance.
- **G-50** Start each language's static analyser rule set from a published best-practice baseline for the language, framework version, and kind of application, or from a widely used alternative the user picks, or from the user's stated preferences; tailor it in the rule set file rather than with suppressions in code, and record the baseline, its version, and every departure with its reason in a decision record.
- **G-58** Change the doctrines only deliberately and from evidence: a conflict G-57 raised, or what users, support, or production showed. Propose each doctrine with the evidence beside it, drawn from the project's code, documents, decision records, and tickets wherever there is anything to read, and write only what the user confirms. Record every amendment after the first set as a decision record that says what changed and why. Give a new doctrine the next `D-nn` id; never reuse or renumber one, and mark a retired doctrine retired rather than deleting it. Never edit a doctrine to fit the requirement in hand.
- Propose, then act. State each fix as a one-line proposal with what it creates or changes, and perform it only after the user agrees. Batch trivial fixes (folders, stubs) into one proposal.
- Never choose a tool for the project. When a language has no formatter or a technology has no skill, name the gap and list what is available in the project's scope or as plugins; the user chooses (T-01).
- Map before you create. If the repository already has an equivalent of a conventional folder, propose the mapping in the project config rather than a second folder.
- Leave stubs honest. A stub root script must say, in its first lines, exactly what it must do when filled in and must exit non-zero until it is.
- The ticket project and knowledge base are a conversation, not a lookup. Ask the user; when they name a system and paste a URL, search the agent's own scope for a skill, MCP server, or CLI for that system (T-05), confirm the project through it, and record the mapping. If the connector is absent or unauthorised, say exactly that, record the mapping anyway, and let health report R-02 or R-03. Never name a system the user did not name (T-01). Record this project's ticket filter where the ticket project is shared and its own root page in the knowledge base (T-14); with no knowledge base in scope, offer the documents folder's knowledge folder in the same page format.
- Ask for the doctrines once the knowledge base is known (O-28). In a project that already has code, documents, decision records, or tickets, follow /aa-pd-discover-doctrines to propose a mission, who the product is for, candidate doctrines, and non-goals, each with the evidence it was drawn from; then follow /aa-pd-define-doctrines, which asks where there is nothing to read. Write only what the user confirms, numbered from D-01. A user who is not ready may skip it; R-48 is then listed as unmet, never guessed.
- Survey only what the repository cannot answer. Infer the stack from what is there; when the repository is blank or leaves it open, ask what is being built, in which languages and frameworks at which versions, for which platforms, deployed where, and built by which pipeline, and record the answers so no one is asked twice.
- Record every tool with the command that checks it and the command that installs it on each platform, and put the install in the root initialize script, so the next machine gets the same tools without this conversation.
- Check the ticket project the moment it is confirmed, before anything else. Read its workflow, the moves between states, the parent links, and the board, and hold them to R-41 and R-43; propose each missing piece with the step that would stumble on it, make it with consent where the user may administer the project and the workflow is this project's alone, and otherwise list it for the administrator or the shared workflow's owner (T-14). A project that cannot carry the life cycle is found hours later, in the middle of other work, when it is not checked first.

## Report

The second health report, then: what was proposed and accepted, what was proposed and
declined, what was recorded as not applicable and why, and what remains for the user. If a
connector was looked for, say which system, whether one was found, and whether it was usable.
Say whether the ticket project can carry the life cycle (R-41, R-43), and list any change still
waiting on its administrator or a shared workflow's owner. Name the ticket filter and the
knowledge root recorded, or say that the documents folder is the knowledge base, and say
whether the feature files were seeded as pages and pulled back (R-46).
