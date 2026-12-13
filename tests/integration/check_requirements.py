"""TON-2. Verify AA page identity, checksums, Gherkin syntax and ID chains offline."""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

from gherkin.parser import Parser


def git(*args):
    return subprocess.check_output(["git", *args]).decode("utf-8")


def read(path, staged):
    return (git("show", ":" + path) if staged else Path(path).read_text(encoding="utf-8")).replace(
        "\r\n", "\n"
    )


def check_page(path, text, page, ids):
    source, checksum, body = text.split("\n", 2)
    url = "https://devpossible.atlassian.net/wiki/spaces/TF/pages/" + page["id"]
    if not re.fullmatch(
        rf"# Generated from the knowledge base page {re.escape(url)} \(version [1-9]\d*\)\. "
        "Do not edit: change the page, then pull it\\.", source
    ):
        raise ValueError(f"{path} has the wrong source")
    if checksum != "# Checksum: sha256:" + hashlib.sha256(body.encode()).hexdigest():
        raise ValueError(f"{path} differs from the approved snapshot")
    feature = Parser().parse(text)["feature"]
    feature_id = page["feature"]
    if "@" + feature_id not in [tag["name"] for tag in feature["tags"]] or feature_id in ids:
        raise ValueError(f"{path} has a missing or duplicate feature ID")
    ids.add(feature_id)
    count = 0
    lines = text.splitlines()
    for child in feature["children"]:
        if "background" in child:
            continue
        scenario = child["scenario"]
        tags = [tag["name"][1:] for tag in scenario["tags"]]
        legacy = [tag for tag in tags if re.fullmatch(r"[A-Z]{3}-[A-Z0-9]+-\d+", tag)]
        aa = [tag for tag in tags if re.fullmatch(r"F-\d{3}-\d+", tag)]
        if (len(legacy) != 1 or len(aa) != 1 or not aa[0].startswith(feature_id + "-")
                or not any(re.fullmatch(r"TON-\d+", tag) for tag in tags)
                or not scenario["steps"] or ids.intersection(legacy + aa)
                or lines[scenario["tags"][0]["location"]["line"] - 2].strip() != "# @TestID: " + legacy[0]):
            raise ValueError(f"{path} invalid scenario or duplicate ID in {scenario['name']}")
        ids.update(legacy + aa)
        count += 1
    if not count:
        raise ValueError(f"{path} has no approved scenarios")
    return count


def check(staged):
    pages = json.loads(read("scripts/requirements.json", staged))
    expected = {f"test/gherkin/{name}.feature" for name in pages}
    actual = (set(git("ls-files", "--", "test/gherkin/*.feature").splitlines()) if staged else
              {p.as_posix() for p in Path("test/gherkin").rglob("*.feature")})
    if not expected or expected != actual:
        raise ValueError(f"Feature inventory mismatch: {expected ^ actual}")
    ids = set()
    count = sum(check_page(p, read(p, staged), pages[Path(p).stem], ids) for p in sorted(actual))
    print(f"Verified {len(actual)} features and {count} scenarios.")


if __name__ == "__main__":
    check("--staged" in sys.argv)
