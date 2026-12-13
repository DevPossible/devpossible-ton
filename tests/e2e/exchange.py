"""TON-3 and TON-4. Compare each reader with an independent expected value.

Each adapter consumes UTF-8 JSON lines containing source and an optional id edit.
It emits one JSON line with data, valid and text, or error for a parse failure.
Package installation (F-012-05) runs separately before this exchange.
"""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]
CONSUMERS = {
    "C#": ["dotnet", "tests/e2e/dotnet/bin/Release/net8.0/Consumer.dll"],
    "JavaScript": ["node", "tests/e2e/javascript.mjs"],
    "Python": [sys.executable, "-X", "utf8", "tests/e2e/python_consumer.py"],
    "Go": ["go", "-C", "tests/e2e/go", "run", "-mod=readonly", "."],
    "Rust": ["cargo", "run", "--locked", "--quiet", "--manifest-path", "tests/e2e/rust/Cargo.toml"],
}


@dataclass(frozen=True)
class Case:
    name: str
    source: str
    data: dict
    comments: tuple[str, ...] = ()
    edit: str | None = None
    valid: bool = True
    schema: bool = False


def fixtures(examples):
    # @TestID: PRS-SYNTAX-101 F-012-01
    yield Case("TON assignment", '{ id = "tie" }', {"id": "tie"})
    yield Case("JSON member", '{"id": "tie"}', {"id": "tie"})
    # @TestID: MLS-EDGE-008 F-006-19
    yield Case("blank lines", '{text = """\n\n\n  """}', {"text": "\n\n\n"})
    # @TestID: PRS-DUP-101 F-012-02
    yield Case("separate scopes", "{ items = [{id=1}, {id=2}] }", {"items": [{"id": 1}, {"id": 2}]})
    # @TestID: SER-COMMENT-101 F-012-03
    yield Case(
        "edit with rationale",
        '// rationale\r\n{ id = "old", /* note */ url = "https://x/#! /* string */" } // end',
        {"id": "new", "url": "https://x/#! /* string */"},
        ("// rationale", "/* note */", "// end"),
        edit="new",
    )
    # @TestID: PRS-KEY-101 F-012-07
    nested = {
        "__proto__": {"id:name": 7},
        "001": [1, 2, {}, [], None],
        "enabled": False,
        "label": "café ☕",
        "fraction": 3.125,
        "quote": 'a"b',
        "path": "a\\b",
        "enum": 1,
        "enumset": 2,
        "TRUE": 3,
        "FALSE": 4,
        "Null": 5,
        "@id": 6,
        "id": 9,
        "ID": 10,
        "a-b": 7,
        "123.5": 8,
        "control": "A\b\fB",
    }
    yield Case("literal JSON keys", json.dumps(nested, ensure_ascii=False), nested)
    # @TestID: PRS-KEY-101 F-012-07, SER-COMPLEX-005, PRS-BASIC-013
    edge = {"true": "text", "null": "x", "undefined": 1, "é": 2, "path": "a\n\\foo", "big": 1e20}
    yield Case("keywords, escapes and exponent", json.dumps(edge, ensure_ascii=False), edge)
    yield Case(
        "inherited field",
        "{(ldl)}\n#! {(ldl) /constructor = string(required) }",
        {"_className": "ldl"},
        valid=False,
        schema=True,
    )
    # @TestID: VAL-SCHEMA-101 F-012-04
    for layout, gap in [("single", " "), ("multi", "\n ")]:
        schema = "\n#! {(ldl)" + gap + "/id = string(required)" + gap + "}"
        for label, fields, valid in [
            ("type", {"id": 1}, False),
            ("missing", {}, False),
            ("valid", {"id": "tie"}, True),
        ]:
            body = "id = " + json.dumps(fields["id"]) if fields else ""
            yield Case(
                f"{layout} schema {label}",
                "{(ldl) " + body + "}" + schema,
                {"_className": "ldl", **fields},
                valid=valid,
                schema=True,
            )

    if examples is not None:
        paths = sorted(examples.glob("*.json"))
        if not paths:
            raise ValueError(f"No JSON examples found in {examples}")
        for path in paths:
            source = path.read_text(encoding="utf-8-sig")
            yield Case(
                path.name, "// LDL example\n" + source, json.loads(source), ("// LDL example",)
            )


# @TestID: PRS-DUP-101 F-012-02, PRS-ERROR-101 F-012-06
INVALID = {
    "{id = 1, id = 2}": "duplicate",
    '{items=[{id = 1, "id" = 2}]}': "duplicate",
    "{} unexpected": "",
    "{} {}": "",
    "{} #!": "",
    "{} #! {(ldl) id = string(required)}": "",
    "{} #! {(ldl) /id = string(1)}": "",
    "{} #! enum(State) [1]": "",
}


def consume(command, requests):
    batch = "".join(json.dumps(request) + "\n" for request in requests)
    process = subprocess.run(
        command,
        cwd=ROOT,
        input=batch,
        encoding="utf-8",
        stdout=subprocess.PIPE,
        check=True,
        timeout=90,
        env={**os.environ, "PYTHONPATH": str(ROOT / "src/Python/devpossible_ton")},
    )
    return [json.loads(line) for line in process.stdout.split("\n") if line]


def canonical(value):
    """Compare JSON numbers by value while distinguishing booleans and numbers."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {key: canonical(item) for key, item in value.items()}
    if isinstance(value, list):
        return [canonical(item) for item in value]
    return value


def check(test, case, result):
    test.assertNotIn("error", result)
    test.assertEqual(
        json.dumps(canonical(result["data"]), sort_keys=True, allow_nan=False),
        json.dumps(canonical(case.data), sort_keys=True, allow_nan=False),
    )
    test.assertIs(result["valid"], case.valid)
    text = result["text"]
    if case.comments:
        test.assertTrue(text.startswith(case.comments[0]))
        previous = -1
        for comment in case.comments:
            test.assertEqual(text.count(comment), 1)
            test.assertGreater(text.index(comment), previous)
            previous = text.index(comment)
    if "id" in case.data:
        test.assertRegex(text.split("#!", 1)[0], r"\bid\s*=")
    if case.schema:
        test.assertIn("#!", text)


def exchange(cases):
    test = unittest.TestCase()
    requests = [
        {"source": case.source, **({"edit": case.edit} if case.edit else {})} for case in cases
    ]
    requests.extend({"source": source} for source in INVALID)
    outputs = []
    for writer, command in CONSUMERS.items():
        results = consume(command, requests)
        test.assertEqual(len(results), len(requests), writer)
        for case, result in zip(cases, results[: len(cases)], strict=True):
            try:
                check(test, case, result)
            except AssertionError as error:
                raise AssertionError(f"{writer} writing {case.name}: {error}") from error
            outputs.append((writer, case, {"source": result["text"]}))
        for (source, expected), result in zip(INVALID.items(), results[len(cases) :], strict=True):
            message = result.get("error", "")
            test.assertTrue(
                message and expected in message.lower(), f"{writer} accepted {source}: {result}"
            )
        print(f"{writer} wrote {len(cases)} fixtures and rejected {len(INVALID)} malformed inputs.")

    for reader, command in CONSUMERS.items():
        results = consume(command, [request for _, _, request in outputs])
        for (writer, case, _), result in zip(outputs, results, strict=True):
            try:
                check(test, case, result)
            except AssertionError as error:
                raise AssertionError(
                    f"{writer} -> {reader} reading {case.name}: {error}"
                ) from error
        print(f"{reader} read {len(results)} outputs from {len(CONSUMERS)} writers.")
    print(
        f"Passed {len(CONSUMERS) ** 2} writer/reader pairs and {len(CONSUMERS) * len(outputs)} exchanges."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--examples", type=Path)
    exchange(list(fixtures(parser.parse_args().examples)))
