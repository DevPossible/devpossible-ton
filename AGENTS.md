<!-- aa-sdlc:begin -->
## AA-SDLC

This repository follows the AA-SDLC software life cycle (https://aasdlc.com). Its conventions are in
`aa.config.yaml`, its requirements are the feature files, and every step is a skill with an
`/aa-` command.

- Ticket project: TON (https://devpossible.atlassian.net/jira/software/projects/TON)
- Knowledge base: TF https://devpossible.atlassian.net/wiki/spaces/TF
- Not sure what to do? Run `/aa-fw-whatsnext`. To check the setup, run `/aa-fw-health`.
<!-- aa-sdlc:end -->

## TON requirements

Use the [TON Runtime Libraries root](https://devpossible.atlassian.net/wiki/spaces/TF/pages/65961985) in TF. Only edit requirements under its Requirements section. Pull approved pages with `./scripts/Sync-Requirements.ps1`. This project uses `test/gherkin` and supports doc strings and tables via the [TON adapter](test/gherkin/README.md). Run `./scripts/Test-Requirements.ps1` offline. Preserve legacy TestIDs and reference AA scenario IDs in new tests. Follow TEST_RULES.md and TEST_ID_GUIDELINES.md.
