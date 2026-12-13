# TON alpha review

[TON-1](https://devpossible.atlassian.net/browse/TON-1) covers the runtime and delivery work from baseline `329e7b3`. This review covers the language libraries, tests, contracts, build, packaging and delivery configuration. [TON-6](https://devpossible.atlassian.net/browse/TON-6) tracks the separate website work.

## Recommendation for LDL

Use strict parsing, keep the document model during edits and require successful schema validation before accepting a change. Keep normative rules in fields. Formatting can move rationale comments and change raw hashes. The tested exchange subset is suitable for alpha evaluation. Keep the libraries on local or explicitly versioned test builds until the release checks are complete.

## Findings and changes

| Impact | Evidence and response |
| --- | --- |
| Data loss | Python rejected equals, JavaScript emitted colons, and literal names could be dropped, coerced or merged. The writers use equals, escape control characters and protect literal names. C# property and schema path matching now distinguishes case. JavaScript retains the leading `@` in parsed names. Check callers relying on the previous behavior. |
| Ambiguous input | Default duplicate handling retains the last value for compatibility with EDG-EDGE-001. Strict modes reject duplicate decoded names in the same scope. Use the [runtime options](../README.md) for LDL. |
| Missed validation | Single-line or multiline embedded rules could be ignored or rejected. Tests cover invalid, missing and valid fields. Wildcard paths such as `/servers/*/port` need to traverse object members as well as array items. Tests exercise both. |
| Lost rationale | Comments survive document edits in source order, usually grouped at the top. JavaScript convenience APIs retain metadata on the original object. Copying or projecting it to JSON can lose comments, hints and schema text. |
| Unusable installs | The npm root entry point mixed CommonJS and ESM. The packed consumer tests now check both and NodeNext declarations. Local archive checks consume the NuGet package, Python wheel, Go source and Rust crate. |
| Delivery risk | The workflows now build and verify the selected commit, validate package versions and wait for the Python compatibility matrix. CI needs a configured GitHub mirror. Hosted execution and registry permissions remain unverified. |

## Evidence

The [shared test](../tests/e2e/exchange.py) ran 14 built-in fixtures plus eight LDL examples from the sibling checkout. Five writers and five readers passed 550 exchanges. Each runtime rejected eight malformed inputs. The built-in suite runs without LDL and covers 350 exchanges.

| Library | Local coverage | Measure |
| --- | ---: | --- |
| C# | 84.85% | Lines, with 75.29% branch coverage |
| JavaScript | 95.63% | Lines, with 87.77% branch coverage |
| Python | 94.76% | Statements on 3.12 |
| Go | 96.6% | Statements |
| Rust | 98.93% | Lines |

The tests ran locally on Windows. Python 3.8 through 3.12 each passed 205 tests. Python 3.8 uses a compatible Gherkin parser. Both CI workflows passed static action validation. The npm production audit reported zero vulnerabilities. The developer tree still reports 19 moderate entries inherited from the [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) through Jest. The proposed forced downgrade was left out. Recheck when upgrading the test runner.

## AA-SDLC and outstanding work

- [TON-2](https://devpossible.atlassian.net/browse/TON-2) uses AA-SDLC 0.6.0, the TON Jira workflow and [Confluence Requirements](https://devpossible.atlassian.net/wiki/spaces/TF/pages/65962011). The 12 generated pages retain 327 legacy scenarios plus seven shared scenarios. Offline checks validate syntax and provenance. The live check also compares the Confluence version and content.
- [Test traceability](../GHERKIN_TEST_MAPPING.md) shows references to 253 of 334 scenarios, including all seven new contracts. The 81 without explicit references include integration, performance and formatting requirements. A passing syntax check does not establish behavioral coverage. The project has no confirmed product doctrine set.
- [TON-3](https://devpossible.atlassian.net/browse/TON-3) leaves some legacy behavior unresolved. F-002-34 allows trailing array commas while the C# array regression expects rejection. F-005-14 lists a different token count from the expected sequence. Unhinted date strings, root arrays, numeric limits, conditional rules and nested type shorthand still need a common policy. Avoid assuming every validation rule works across languages.
- [TON-4](https://devpossible.atlassian.net/browse/TON-4) delivers [Go](../src/Go/README.md) and [Rust](../src/Rust/README.md) as native alpha libraries. Their README files list supported rules. Avoid using reserved metadata names as user fields when converting documents to JSON. Follow the [native release checks](native-releases.md) before public distribution.
