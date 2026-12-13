# Scenario traceability

[Confluence Requirements](https://devpossible.atlassian.net/wiki/spaces/TF/pages/65962011) owns the feature definitions. The [AA-SDLC adapter](test/gherkin/README.md) pulls approved scenarios into `test/gherkin`. Each scenario has a Jira ticket, an AA ID and a legacy TestID. Keep both IDs beside the corresponding assertion.

## Inspect the mapping

After initialization, run the following from the repository root with the repository Python environment. On Linux and macOS use `.venv/bin/python`.

```powershell
./scripts/Test-Requirements.ps1
.venv/Scripts/python.exe tests/integration/trace_scenarios.py
.venv/Scripts/python.exe tests/integration/trace_scenarios.py --missing
rg -n 'PRS-DUP-101|F-012-02' test/gherkin src tests
```

The report counts each scenario once per suite when the test source mentions either identifier. The Any column counts the union. The shared column scans the exchange driver. A reference makes a test discoverable. It cannot prove that every step executes or passes. Missing IDs may indicate unlinked tests, unsupported features or gaps in assertions.

## Cross-language conformance

| AA ID | TestID | Verification |
| --- | --- | --- |
| F-012-01 | PRS-SYNTAX-101 | Parse equals and JSON members, then check canonical writes |
| F-012-02 | PRS-DUP-101 | Reject duplicate keys in strict mode and distinguish nested scopes |
| F-012-03 | SER-COMMENT-101 | Edit an ID, serialize, reparse and check comment order |
| F-012-04 | VAL-SCHEMA-101 | Validate wrong, missing and correct values against one-line and multiline schemas |
| F-012-05 | INT-PACKAGE-101 | Import local packages and run public API calls |
| F-012-06 | PRS-ERROR-101 | Reject malformed schema syntax and trailing tokens |
| F-012-07 | PRS-KEY-101 | Preserve quoted, reserved, numeric-looking and prototype-like names |

[Exchange fixtures](tests/e2e/exchange.py) compare each public reader against independently expected values. [JavaScript package consumers](src/JavaScript/devpossible-ton/tests/package.mjs) exercise ESM, CommonJS and TypeScript. The [archive checks](scripts/Test-NativePackages.ps1) exercise NuGet, the Python wheel, the Go module and the Rust crate. Run `./pack.ps1` on a clean commit for all checks. See the [review](docs/review.md) for known gaps.
