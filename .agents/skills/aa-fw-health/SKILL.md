---
name: aa-fw-health
description: Aggregate every requirement the installed skills declare, probe each one by doing, and report what is met, unmet, or not applicable, what depends on each, and the state of the install. Never blocks, never changes anything.
aa:
  discipline: framework
  step: health
  guidance_sets: [every-step]
  guidance: [G-04]
  requires: [R-07, R-14, R-15]
---

# /aa-fw-health

The one place the framework's expectations are enumerated and checked (T-10, T-11). It works
anywhere: inside a project, or on a machine with nothing but the install. It reports and never
blocks, and it changes nothing: no file, no ticket, no page, no install. If a probe would need
to create or install something to succeed, the requirement is unmet and `/aa-fw-init` is the
remedy.

## Procedure

1. **Find the install.** Locate the installed content package: the harnesses the project and
   user configs name under `targets:`, and the skill folders each reads (for example
   `.claude/skills/` or `.agents/skills/` in the repository, `~/.claude/skills/` or
   `~/.agents/skills/` at user scope); in the aa-sdlc repository itself, `src/aa-sdlc/`. Under it, find `skills/`, `workflow/guidance-sets/`, `requirements/`, and
   `build-info.json` if present. Record the target, the scope or scopes found, the package
   version and commit, and whether a newer package version is known. If nothing is installed,
   say so and stop after reporting the environment.
2. **Aggregate the declared requirements.** For every `SKILL.md` under the install, read the
   frontmatter: `aa.requires` directly, plus the `requires` of every set named in
   `aa.guidance_sets`, resolved from `workflow/guidance-sets/<set>.yaml`. Then do the same for
   every step in `workflow/steps/` and every process in `workflow/processes/`, because a step
   whose skill is not yet installed still declares what that skill will need, and a project is
   held to the whole workflow, not to the skills that happen to be present. Do the same for any
   installed plugin's skills and manifest. Build one list of requirement ids, and for each id
   the skills, steps, and plugins that depend on it, marking which of those have a skill
   installed. Do not read the registry table for this; the installed package is the truth for
   what is declared.
3. **Resolve each id to its definition.** In `requirements/*.feature`, find the scenarios
   tagged with the id. The feature file names the kind (environment, project, tooling,
   coverage); the scenario tag names the level (`@required`, `@recommended`,
   `@informational`); the met scenario's `Given` steps are the probe; the unmet scenarios'
   remedy lines are the remedy. An id with no scenario is reported as **undefined** and is
   never guessed at.
4. **Read the project context, if a project is in scope.** Find `aa.config.yaml` at the
   repository root and merge it with any user, team, or enterprise scope it names. Read the
   development environment configuration in the documents folder if it exists: it records the
   requirements the project has declared not applicable and why, and the connectors it expects.
   If there is no repository, every project and tooling requirement is **not applicable:
   no project in scope**.
5. **Probe each requirement by doing.** Perform the met scenario's `Given` steps with the tools
   you actually have. To check the ticket system, read a ticket by id through whatever CLI, MCP
   server, or connector is in scope; to check source control, read the remote; to check the
   build, run the root build script; to check a linter, run the lint switch. To check the ticket
   project's configuration (R-41, R-43), read its issue types, its workflow states and the moves
   between them, the parent links it allows, and its board, and hold them to the life cycle: a
   name that exists proves nothing if two life-cycle states share it or no move reaches it. To
   check the project's tools (R-44, R-45), read `stack` and `tools` in the project config, find a
   tool for every category each language needs, and run each tool's check command, comparing the
   version it prints with the one listed. To check the feature files (R-46), run
   `scripts/aa-sdlc/Test-FeatureProvenance.ps1` over the features folder, and where the
   documents folder is the knowledge base, run `scripts/aa-sdlc/Sync-FeatureFiles.ps1` with
   its check switch; neither changes anything. Every probe of the ticket system or the knowledge base reads only this project's:
   its tickets through `conventions.ticket.filter` and its pages under
   `conventions.knowledge.root`, never the whole ticket project or space (T-14, G-55). A file
   that exists proves nothing on its own. Time-box any probe that could hang; a probe that cannot complete
   is unmet with the reason, never silently skipped. Where a probe would change anything, do
   not perform it: report unmet and name the remedy.
6. **Classify.** Each id is exactly one of **met**, **unmet**, **not applicable** (with the
   reason: no project in scope, the target lacks the capability, or the development environment
   configuration records the exception), or **undefined**. Informational requirements are
   reported as present or absent, never as failures.
7. **Report** in the shape below. Return it to the user. Write it to the documents folder only
   if the user asked for a file.

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.

*For this step:*

- **G-04** During development run focused checks; before review run the affected build, lint and relevant test tiers, retaining actual output and declaring the scope. At actual branch finish run full build, lint, provenance and every test tier; at release satisfy the release checks. Instruction-only changes use the framework's applicable structural validation rather than claiming product behavior.
- Probe by doing, not by looking. To check the ticket system, read a ticket; to check source control, read the remote; to check the build, run the build script. A configuration file that exists proves nothing.
- Probe the ticket project's configuration, not only its names. Read its workflow states, the moves between them, the parent links it allows, and its board; a mapping whose names all exist can still leave two life-cycle states on one workflow state or a step with no move to make (R-43).
- Report not-applicable as its own status. A requirement that cannot apply here (hooks on a target with no hooks) is not a failure and must not look like one.
- Change nothing. If a probe would need to create, write, or install anything to succeed, report it as unmet and name /aa-fw-init as the remedy.
- Group the report by kind (environment, project, tooling, coverage) and lead with required-and-unmet.

## Report shape

```
# /aa-fw-health

## Install
Target: <target> | Scope(s): <user, project> | Package: <version> (<commit>) | Newer available: <yes/no/unknown>
Skills: <n> (<list or "all steps">) | Commands: <n> | Plugins: <list or none> | Guidance sets: <present beside the skills, or missing>

## Required and unmet                      <- lead with this; omit the section if empty
| Id | Requirement | Depends on it | Remedy |

## Environment: what the agent can reach
| Id | Level | Status | How probed | Note |
## Project: what the repository contains
| Id | Level | Status | How probed | Note |
## Tooling: what the project supplies
| Id | Level | Status | How probed | Note |
## Coverage: what skills are in scope
| Id | Level | Status | How probed | Note |

## Guided only on this target
<guidance that would be enforced by a hook where the target supports hooks (R-15); here it is guided>

## Coverage by discipline and technology
<per discipline: steps with a skill installed / steps defined>
<per detected technology: skill or plugin in scope, or none>

## Undefined
<ids declared by an installed skill with no scenario in requirements/>
```

Every row's **How probed** says what was actually done: the command run, the ticket read, the
file opened. **Note** carries the not-applicable reason or the unmet detail. Counts are
computed, not estimated (G-02). Coverage is reported per discipline and technology, never as
headcount (T-13).

## What health never does

- Block, gate, or refuse anything, whatever it finds (T-10).
- Create, modify, or delete a file, ticket, page, or install to make a probe pass.
- Name a tool the project has not chosen. A gap is reported as a category ("no formatter for
  this language") with what is available in scope or as a plugin; the choice is the user's
  (T-01).
- Treat "not applicable" as a failure, or hide it. It is its own status with its reason.
