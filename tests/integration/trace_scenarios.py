"""Count explicit scenario references in tests. Run from the repository root."""

import argparse
from pathlib import Path
import re

SUITES = {
    "C#": ("src/CSharp/DevPossible.Ton.Tests", "**/*.cs"),
    "JS": ("src/JavaScript/devpossible-ton/tests", "**/*.*"),
    "Python": ("src/Python/devpossible_ton/tests", "**/*.py"),
    "Go": ("src/Go", "**/*_test.go"),
    "Rust": ("src/Rust/tests", "**/*.rs"),
    "Shared": ("tests/e2e", "exchange.py"),
}
IDS = re.compile(r"\b(?:F-\d{3}-\d+|[A-Z]{3}-[A-Z0-9]+-\d+)\b")


def references(root, pattern):
    ids = set()
    files = list(Path(root).glob(pattern))
    if root == "src/Rust/tests":
        files.extend(Path("src/Rust/src").glob("*.rs"))
    for file in files:
        if file.suffix in {".cs", ".ts", ".mjs", ".js", ".py", ".go", ".rs"} and not {
            "obj", "bin", "node_modules", "target"
        }.intersection(file.parts):
            ids.update(IDS.findall(file.read_text(encoding="utf-8")))
    return ids


def report(missing):
    suites = {name: references(*options) for name, options in SUITES.items()}
    suites["Any"] = set.union(*suites.values())
    totals = [0] * (len(suites) + 1)
    print("| Feature | Total | " + " | ".join(suites) + " |")
    print("| --- |" + " ---: |" * len(totals))
    for file in sorted(Path("test/gherkin").glob("*.feature")):
        rows = [
            set(IDS.findall(line))
            for line in file.read_text(encoding="utf-8").splitlines()
            if line.strip().startswith("@TON-")
        ]
        counts = [len(rows)] + [
            sum(bool(row & ids) for row in rows) for ids in suites.values()
        ]
        totals = [a + b for a, b in zip(totals, counts)]
        print(f"| {file.stem} | " + " | ".join(map(str, counts)) + " |")
        if missing:
            for row in rows:
                if not row.intersection(suites["Any"]):
                    print("  ", *sorted(row))
    print("| Total | " + " | ".join(map(str, totals)) + " |")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--missing", action="store_true")
    report(parser.parse_args().missing)
