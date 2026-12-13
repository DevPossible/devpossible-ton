"""Exercise the Confluence-to-Gherkin contract without Atlassian credentials."""

import hashlib
import json
from pathlib import Path
import unittest

from check_requirements import check_page


class SnapshotTests(unittest.TestCase):
    path = Path("test/gherkin/conformance.feature")
    snapshot = path.read_text(encoding="utf-8")
    page = json.loads(Path("scripts/requirements.json").read_text(encoding="utf-8"))[
        "conformance"
    ]

    def check(self, text, ids=None):
        return check_page(self.path, text, self.page, set() if ids is None else ids)

    def test_real_page(self):
        self.assertGreaterEqual(self.check(self.snapshot), 7)

    def test_wrong_origin(self):
        with self.assertRaisesRegex(ValueError, "wrong source"):
            self.check(self.snapshot.replace(self.page["id"], "0", 1))

    def test_local_edits(self):
        with self.assertRaisesRegex(ValueError, "approved snapshot"):
            self.check(self.snapshot + "\n")

    def test_duplicate_ids_between_pages(self):
        for identifier in ("F-012", "F-012-01", "PRS-SYNTAX-101"):
            with self.subTest(identifier=identifier), self.assertRaisesRegex(
                ValueError, "duplicate"
            ):
                self.check(self.snapshot, {identifier})

    def test_valid_checksum_does_not_excuse_broken_links(self):
        header, _, body = self.snapshot.split("\n", 2)
        for original, replacement in (
            ("@TON-3 @TON-4", "@orphan"),
            ("@F-012-01", "@F-001-01"),
            ("@F-012-01", "@F-012-02"),
            ("# @TestID: PRS-SYNTAX-101", "# no test id"),
        ):
            changed = body.replace(original, replacement, 1)
            checksum = hashlib.sha256(changed.encode()).hexdigest()
            with self.subTest(value=replacement), self.assertRaisesRegex(
                ValueError, "invalid scenario"
            ):
                self.check(f"{header}\n# Checksum: sha256:{checksum}\n{changed}")
