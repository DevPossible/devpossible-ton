package ton_test

import (
	"errors"
	"math"
	"reflect"
	"strings"
	"testing"

	"github.com/DevPossible/devpossible-ton/src/Go"
)

const guid = "550e8400-e29b-41d4-a716-446655440000"

// @TestID: PRS-BASIC-006 F-008-08, PRS-BASIC-007 F-008-09, PRS-BASIC-008 F-008-10,
// PRS-BASIC-009 F-008-11, PRS-BASIC-010 F-008-12, PRS-BASIC-011 F-008-13,
// PRS-BASIC-012 F-008-14, PRS-BASIC-013 F-008-15, ARR-ROOT-001 F-001-22
func TestTypedValues(t *testing.T) {
	source := "\ufeff[|active|,|read|write|,||,{" + guid + "}," + guid + ", 0xDEAD, -0b101, true, false, null, undefined, 1.2e-3,[],[1,2,],{x=2}]"
	doc := mustParse(t, source)
	expected := []any{ton.Enum("active"), ton.EnumSet{"read", "write"}, ton.EnumSet{}, ton.GUID(guid), ton.GUID(guid), int64(57005), int64(-5), true, false, nil, ton.Undefined{}, 0.0012, []any{}, []any{int64(1), int64(2)}}
	if len(doc.Array) != len(expected)+1 || !reflect.DeepEqual(doc.Array[:len(expected)], expected) {
		t.Fatalf("%#v", doc.Array)
	}
	data := doc.Data().([]any)
	if data[0] != "active" || !reflect.DeepEqual(data[1], []string{"read", "write"}) || data[3] != guid || data[10] != nil {
		t.Fatal(data)
	}
	if !reflect.DeepEqual(doc.Array, mustParse(t, serialize(t, doc)).Array) {
		t.Fatal("typed array changed")
	}
}

// @TestID: PRS-COMPLEX-002 F-008-19, PRS-COMPLEX-003 F-008-20, PRS-COMPLEX-004 F-008-21,
// PRS-BASIC-017 F-008-29, PRS-BASIC-014 F-008-17, PRS-BASIC-015 F-008-18
func TestObjectMetadata(t *testing.T) {
	doc := mustParse(t, "#@ tonVersion='1', author='Me'\n{(app:3) port=%1 port=3 2024='event' @user=$'me' data=^[true] flag=&false child:object={x=1} {(leaf) id=12}}")
	root := doc.Root
	if root.ClassName != "app" || root.InstanceCount != 3 || root.Hints["port"] != 0 || root.Hints["flag"] != '&' || doc.Header["author"] != "Me" {
		t.Fatal(doc)
	}
	if root.Properties["2024"] != "event" || root.Properties["@user"] != "me" || root.Children[0].ClassName != "leaf" {
		t.Fatal(root)
	}
	data := doc.Data().(map[string]any)
	if data["_instanceId"] != 3 || data["_children"].([]any)[0].(map[string]any)["_className"] != "leaf" {
		t.Fatal(data)
	}
	delete(root.Properties, "2024")
	root.Properties["z"] = "last"
	root.Properties["a"] = "first"
	text := serialize(t, doc)
	if !strings.HasPrefix(text, "#@ tonVersion = '1', @author = 'Me'") || mustParse(t, text).Header["author"] != "Me" || !strings.Contains(text, "child:object = ") || doc.Validate() != nil {
		t.Fatal(text)
	}
	if strings.Contains(text, "2024") || !strings.Contains(text, "a = 'first', z = 'last'") || !reflect.DeepEqual(doc.Data(), mustParse(t, text).Data()) {
		t.Fatal(text)
	}
}

// @TestID: MLS-COMPLEX-003 F-006-07, MLS-VALID-001 F-006-21, MLS-BASIC-004 F-006-06
func TestMultiline(t *testing.T) {
	for _, q := range []string{"'''", "\"\"\""} {
		input := "{text=" + q + "\r\n  Line with \\t tab\r\n  Line with \\\" quotes\r  Line with \\\\ backslash\n  Unicode: \\u0041\\u0042\\u0043\n" + q + "}"
		doc := mustParse(t, input)
		want := "Line with \t tab\nLine with \" quotes\nLine with \\ backslash\nUnicode: ABC"
		if doc.Root.Properties["text"] != want || mustParse(t, serialize(t, doc)).Root.Properties["text"] != want {
			t.Fatalf("%q", doc.Root.Properties["text"])
		}
	}
}

// @TestID: FMT-FORMAT-001 F-003-01, FMT-FORMAT-002 F-003-02, FMT-FORMAT-003 F-003-03
func TestFormat(t *testing.T) {
	input := "{name='Test',version=1.0,active=true,nested={a=1,b=2}}"
	pretty := "#@ tonVersion = '1'\n\n{\n    name = $'Test',\n    version = %1.0,\n    active = true,\n    nested = {\n        a = %1,\n        b = %2\n    }\n}"
	compact := "{name = 'Test', version = 1.0, active = true, nested = {a = 1, b = 2}}"
	for style, want := range map[bool]string{false: compact, true: pretty} {
		got, err := ton.Format(input, style)
		if err != nil || got != want {
			t.Fatalf("%v %q", err, got)
		}
		again, err := ton.Format(got, style)
		if err != nil || again != got {
			t.Fatalf("second pass: %v %q", err, again)
		}
		got, err = ton.Format("{/* note */ id="+guid+", list=[1]}", style)
		if err != nil || !strings.HasPrefix(got, "/* note */\n") {
			t.Fatal(err, got)
		}
		mustParse(t, got)
	}
	if _, err := ton.Format("}", true); err == nil {
		t.Fatal("missing error")
	}
}

// @TestID: PRS-ERROR-001 F-008-28, LEX-ERROR-001 F-005-26
func TestMalformed(t *testing.T) {
	for _, input := range []string{
		"", "42", "/*", "{id='unclosed}", "{id=\"bad\\q\"}", "{id='bad\nline'}", "{id='unfinished\\",
		"{(}", "{(class:0)}", "{(class:-1)}", "{(class:abc)}", "{(class}", "{id}", "{id=}", "{id=1,,}",
		"{id=%$1}", "{id=|a}", "{id=|1|#}", "{id=|}", "{id=1_000}", "{id=0x1_2}", "{id=0b2}", "{id=0x}",
		"{id=1e+}", "{id=1_0.0}", "{id=1e+999}", "{id=9223372036854775808}", "{id=?}", "{id=[1 2]}", "[[", "[{", "{{",
		"#@ =1 {}", "#@ version {}", "#@ version=, {}", "#@ version=1,version=2 {}",
	} {
		_, err := ton.Parse(input, ton.ParseOptions{Strict: true})
		var syntax *ton.ParseError
		if !errors.As(err, &syntax) || syntax.Line < 1 || syntax.Column < 1 {
			t.Errorf("input %q returned %v", input, err)
		}
	}
	if _, err := ton.Parse("\xff"); err == nil {
		t.Fatal("invalid encoding")
	}
}

// @TestID: EDG-EDGE-017
func TestDepth(t *testing.T) {
	for _, options := range [][]ton.ParseOptions{{{MaxDepth: -1}}, {{MaxDepth: 513}}, {{}, {}}} {
		if _, err := ton.Parse("{}", options...); err == nil {
			t.Fatal(options)
		}
	}
	for _, src := range []string{"[[]]", "{a={}}", "[{x=[]}]", "[{}]"} {
		if _, err := ton.Parse(src, ton.ParseOptions{MaxDepth: 1}); err == nil {
			t.Fatal(src)
		}
	}
	for _, src := range []string{"[]", "[1]", "{a=1}"} {
		if _, err := ton.Parse(src, ton.ParseOptions{MaxDepth: 1}); err != nil {
			t.Fatal(err)
		}
	}
}

// @TestID: EDG-EDGE-017
func TestInvalidEdits(t *testing.T) {
	doc := mustParse(t, "{}")
	for _, bad := range []any{math.NaN(), math.Inf(-1), "\xff", ton.GUID("bad"), ton.Enum("bad|"), ton.EnumSet{"bad!"}, []int{1}, []any{complex(1, 2)}, (*ton.Object)(nil), &ton.Object{ClassName: "x y"}, doc.Root} {
		doc.Root.Properties["x"] = bad
		if _, err := doc.Serialize(); err == nil {
			t.Errorf("expected error for %T", bad)
		}
	}
	if doc.Validate() == nil {
		t.Fatal("cycle")
	}
	for _, d := range []*ton.Document{nil, {}, {Root: doc.Root, Array: []any{}}} {
		if _, err := d.Serialize(); err == nil || d.Validate() == nil {
			t.Fatal("invalid root")
		}
	}
	for _, d := range []*ton.Document{
		{Array: []any{}, Header: map[string]any{"": 1}},
		{Array: []any{}, Header: map[string]any{"author": complex(1, 2)}},
		{Root: &ton.Object{Properties: map[string]any{"\xff": nil}}},
		{Root: &ton.Object{Properties: map[string]any{"x": true}, Hints: map[string]byte{"x": '!'}}},
		{Root: &ton.Object{Children: []*ton.Object{nil}}},
	} {
		if _, err := d.Serialize(); err == nil {
			t.Error("accepted invalid document")
		}
	}
}
