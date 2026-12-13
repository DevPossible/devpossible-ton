---
name: aa-qa-e2e-tests
description: "Automate the scenarios that can only be proven through the whole system as the user sees it, and where a user interface exists, the visual regression suite that catches what functional tests cannot."
aa:
  discipline: testing
  step: e2e-tests
  guidance_sets: [every-step, anchored-step, repository-write, test-writing]
  guidance: [G-21, G-30, G-49]
  requires: [R-16, R-25, R-26, R-17]
---

# /aa-qa-e2e-tests

Automate the scenarios that can only be proven through the whole system as the user sees it, and where a user interface exists, the visual regression suite that catches what functional tests cannot.

## Anchor

Anchor first (G-22). Read the ticket, linked scenarios and knowledge page; check requirement currency under G-54. Pull instructions below apply only when the snapshot changed or currency is unknown. If no ticket system is reachable, record the anchor and artifacts locally, say so, and continue (T-05, T-10).

## Inputs

- The scenarios assigned to the end-to-end tier by the strategy
- The system and its dependencies, started in containers from the repository's definitions where the stack allows (O-12)
- The project's end-to-end and visual testing tool categories

## Procedure

1. **Anchor, pull, and check currency.** Read the ticket and pull the feature pages it links to:
   their Approved scenarios into the features folder, and the page versions recorded on the
   ticket (G-54). For a documents-folder knowledge base run `scripts/aa-sdlc/Sync-FeatureFiles.ps1
   -KnowledgeRoot <folder> -FeaturesRoot <features>`; otherwise read each page and convert it with
   `ConvertFrom-FeaturePage` from `scripts/aa-sdlc/AaFeatures.psm1`. Then read the pulled
   scenarios the test strategy assigns to the end-to-end tier. If the ticket records a revision
   or page versions, compare them with the head and the pages now, and record what changed
   (O-13). Read the
   happy-path end-to-end tests Development already wrote for those scenarios (O-08); this step
   adds to them and does not repeat them (G-21).
2. **Start the environment from the repository.** Bring up the system and its dependencies in
   containers from the committed definitions (O-12, G-30) and record the revision under test.
   A missing or broken definition is a finding on the ticket. A dependency that cannot be
   containerised is reached in a shared environment, and every test that needs it is marked
   with the reason.
3. **Decide what only end-to-end can see.** For each assigned scenario, say what must be proven
   through the real entry points and what a lower tier already proves. Anything the scenarios
   do not say about the user's path becomes a question on the ticket and a Draft scenario
   proposed on its feature page, never an edit to the feature file (G-18, G-21).
4. **Write each test the way a user would act,** on a branch that references the ticket (G-39).
   Drive the system through its real entry points and never reach into internals to make a
   test pass. Every test creates the data it needs and cleans it up, controls time and
   randomness, and runs alone and in any order with the same result (O-23, G-46). Each test
   lives under the end-to-end folder and is tagged with the id of the scenario it proves (G-25,
   G-49).
5. **Where a user interface exists, build the visual regression suite** in the same folder. The
   baselines are versioned beside the tests, captured from the containerised environment so
   they are stable, and any change to a baseline appears in the staged diff for review rather
   than being accepted silently.
6. **Run the tier from the root test script** with the end-to-end tier selected, then each new
   test alone and the tier in shuffled order, and quote the output (G-04, O-23). A test that
   fails intermittently remains unresolved evidence under G-46 and is never wrapped in a
   retry (G-06). Tear the environment down afterwards.
7. **Stage and present.** Stage the tests, the baselines, any container definition changes, and
   the page changes where the knowledge base is the documents folder, as one change set with a
   Conventional Commit message naming the ticket (G-33, G-39), present the staged diff and the
   message; honor existing explicit task commit authorization (O-17, G-40).
8. **Update the ticket** with which scenarios now have end-to-end tests, which tests depend on
   a shared environment and why, which tests are quarantined and under what ticket, and what
   remains, linked both ways (G-12, G-26). Then report.

## Artifacts

**End-to-end test suite** in tests/e2e. Done when:

- Runs from the root test script with the e2e tier
- Each test maps to a scenario by tag; intermittent failures remain tracked and unresolved, with only explicitly authorized quarantine and no retry into green

**Visual regression suite** in tests/e2e. Done when:

- Baselines are versioned and reviewed when they change

## Guidance

Read these guidance sets before starting; each is one file, installed beside this skill:

- `.agents/skills/aa-guidance/sets/every-step.md`: What every step does regardless of discipline: compute rather than estimate, read before writing, never suppress a failure, report exactly, write for a reader with no context, and touch only what is this project's in systems shared with others.
- `.agents/skills/aa-guidance/sets/anchored-step.md`: What every step that anchors on a ticket does: anchor first and check requirement currency, update the ticket at meaningful checkpoints, put artifacts where the workflow says, link both ways, stay inside the one configured ticket project.
- `.agents/skills/aa-guidance/sets/repository-write.md`: What every step that changes files in the repository does: keep artifacts with the code, write Conventional Commit messages, one cohesive change per commit, stage and present rather than commit, and name the purpose of every change.
- `.agents/skills/aa-guidance/sets/test-writing.md`: What every step that writes or extends automated tests does: prove with the actual run, and keep every test deterministic and independent.

*For this step:*

- **G-21** Start from the scenarios pulled from the feature pages, then apply general testing strategies (boundaries, state transitions, error and recovery paths, concurrency, realistic user interaction sequences) to find what the requirement did not say. Record each gap as a question on the ticket and a Draft scenario proposed on its feature page, never in the feature file.
- **G-30** Run the end-to-end tier against the system and its dependencies started in containers from definitions committed to the repository, so it runs the same way on any machine and in the pipeline. Reach a shared environment only for a dependency that cannot be containerised, and record which tests depend on it.
- **G-49** Give every feature a stable id (F-nnn) and every scenario one derived from it (F-nnn-nn), assigned on its feature page once and never renumbered or reused; tag or name every automated test with the ids of the scenarios it proves, so coverage is the set of scenario ids that at least one test names.
- Drive the system the way a user does, through its real entry points; do not reach into internals to make a test pass.
- Own the test data. Every end-to-end test creates what it needs and cleans up; a test that depends on leftover state will lie eventually.
- Own the environment too. Start it from the repository's container definitions and tear it down after; a test that needs a shared environment is marked and the reason recorded (O-12).
- Retain intermittent failures and affected claims with a distinguishing experiment; quarantine requires explicit authorization and a defect ticket and never makes affected acceptance green (G-06, G-46, O-23).

## Report

State what was produced and where, link actual run output and summarize its scope and results, name failures/skips and what remains (G-15). Update the anchor at the meaningful milestone (G-12), referencing one proportionate evidence record instead of repacking unchanged proof. Stage only task-owned changes; honor existing explicit task commit authorization, otherwise present the diff and Conventional Commit message without committing (G-40).
