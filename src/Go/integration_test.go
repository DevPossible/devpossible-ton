package ton_test

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/DevPossible/devpossible-ton/src/Go"
)

func mustParse(t *testing.T, input string) *ton.Document {
	t.Helper()
	doc, err := ton.Parse(input)
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func serialize(t *testing.T, doc *ton.Document) string {
	t.Helper()
	text, err := doc.Serialize()
	if err != nil {
		t.Fatal(err)
	}
	return text
}

// @TestID: PRS-SYNTAX-101 F-012-01, INT-PACKAGE-101 F-012-05, PRS-KEY-101 F-012-07
func TestIntegrationAssignments(t *testing.T) {
	for _, src := range []string{
		"{id='tie'}", "{\"id\":\"tie\"}",
		"{id = \"tie\", \"001\": [1, 2, {}, [], null], \"__proto__\": { \"id:name\":7 }, \"true\":false, \"null\":null, \"undefined\":\"ok\", \"é\":\"café ☕\", path:'a\\n\\\\foo', big:1e20}",
	} {
		doc := mustParse(t, src)
		text := serialize(t, doc)
		if !strings.Contains(text, "id = 'tie'") || !reflect.DeepEqual(doc.Data(), mustParse(t, text).Data()) {
			t.Fatal(text)
		}
	}
}

// @TestID: PRS-DUP-101 F-012-02, EDG-EDGE-001, EDG-ERROR-008
func TestIntegrationDuplicates(t *testing.T) {
	options := ton.ParseOptions{Strict: true}
	for _, input := range []string{"{id=1,\n id=2}", "{items=[{id=1,\n \"id\"=2}]}", "{\"id\":null,\n \"\\u0069d\":false}"} {
		_, err := ton.Parse(input, options)
		var parseErr *ton.ParseError
		if !errors.As(err, &parseErr) || !strings.Contains(err.Error(), "duplicate") || parseErr.Line != 2 || parseErr.Column != 2 {
			t.Fatalf("%s: %v", input, err)
		}
	}
	if _, err := ton.Parse("{items=[{id=1},{id=2}]}", options); err != nil {
		t.Fatal(err)
	}
	if mustParse(t, "{id=1,id=2}").Root.Properties["id"] != int64(2) {
		t.Fatal("last assignment did not win")
	}
}

// @TestID: SER-COMMENT-101 F-012-03, VAL-SCHEMA-101 F-012-04
func TestIntegrationDocumentEdits(t *testing.T) {
	for _, gap := range []string{" ", "\n "} {
		rule := "\n#! {(ldl)" + gap + "/id = string(required)" + gap + "}"
		doc := mustParse(t, "// rationale\r\n{(ldl) id=1, /* note */ url='https://x/#! /* string */'} // end"+rule)
		if doc.Validate() == nil || mustParse(t, "{(ldl)}"+rule).Validate() == nil {
			t.Fatal("schema ignored")
		}
		doc.Root.Properties["id"] = "new"
		text := serialize(t, doc)
		if !strings.HasPrefix(text, "// rationale\n/* note */\n// end\n") || !strings.Contains(text, "#!") {
			t.Fatal(text)
		}
		back := mustParse(t, text)
		expected := map[string]any{"id": "new", "url": "https://x/#! /* string */", "_className": "ldl"}
		if back.Validate() != nil || !reflect.DeepEqual(back.Data(), expected) || serialize(t, back) != text {
			t.Fatal(text)
		}
	}
}

// @TestID: PRS-ERROR-101 F-012-06
func TestIntegrationMalformed(t *testing.T) {
	for _, input := range []string{"{} unexpected", "{} {}", "{} #!", "{} #! {(ldl) id = string(required)}", "{} #! {(ldl) /id = string(1)}", "{} #! enum(State) [1]"} {
		if _, err := ton.Parse(input); err == nil {
			t.Errorf("accepted %s", input)
		}
	}
}
