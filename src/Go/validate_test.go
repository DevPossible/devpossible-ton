package ton_test

import (
	"reflect"
	"strings"
	"testing"

	"github.com/DevPossible/devpossible-ton/src/Go"
)

// @TestID: VAL-BASIC-001 F-011-01, VAL-BASIC-002 F-011-02, VAL-BASIC-003 F-011-03,
// VAL-BASIC-004 F-011-04, VAL-BASIC-007 F-011-07, VAL-BASIC-008 F-011-08,
// VAL-BASIC-009 F-011-19, VAL-FORMAT-001 F-011-11, VAL-FORMAT-002 F-011-12,
// VAL-FORMAT-003 F-011-13, VAL-FORMAT-004 F-011-14, VAL-FORMAT-005 F-011-15
func TestValidationRules(t *testing.T) {
	for _, tc := range []struct{ rule, good, bad string }{
		{"string(required)", "'name'", "undefined"},
		{"any(notNull)", "true", "null"},
		{"string(nonEmpty,minLength(2),maxLength(4))", "'aé'", "''"},
		{"string(length(1))", "'🙂'", "'abc'"},
		{"int(min(0),max(150))", "30", "151"},
		{"integer(positive)", "1", "1.5"},
		{"float(positive,nonNegative)", "0.01", "-1"},
		{"number(negative,nonPositive)", "-3", "0"},
		{"bool", "true", "1"},
		{"null", "null", "undefined"},
		{"undefined", "undefined", "null"},
		{"array(minCount(1),maxCount(3),nonEmpty)", "[1,2,3]", "[]"},
		{"array(count(2),unique)", "['a','b']", "['a','a']"},
		{"array:int(sorted)", "[1,2,2]", "[3,1]"},
		{"array:string(sorted,minLength(2))", "['ab','cd']", "['z','a']"},
		{"array:array:int(positive)", "[[1,2],[3]]", "[[1,-1]]"},
		{"array:int", "[1,2]", "[1,'2']"},
		{"array", "[]", "0"},
		{"string(format(email))", "'test@example.com'", "'hello'"},
		{"string(format(url))", "'https://example.com'", "'/bad'"},
		{"date", "'2024-01-15T10:30:00Z'", "'2024-02-30'"},
		{"guid", guid, "'no-guid'"},
		{"guid", "'" + guid + "'", "true"},
		{"string(pattern('^[A-Z]{3}-[0-9]{3}$'))", "'ABC-123'", "'abc-123'"},
		{"object:person", "{(person)}", "{}"},
		{"person", "{(person)}", "{(other)}"},
		{"enum", "|red|", "|red|green|"},
		{"enumSet(nonEmpty)", "|red|green|", "||"},
	} {
		t.Run(tc.rule, func(t *testing.T) {
			for input, valid := range map[string]bool{tc.good: true, tc.bad: false} {
				doc := mustParse(t, "{x="+input+"} #! { /x = "+tc.rule+" }")
				for _, d := range []*ton.Document{doc, mustParse(t, serialize(t, doc))} {
					if err := d.Validate(); (err == nil) != valid {
						t.Fatalf("%q: %v", input, err)
					}
				}
			}
		})
	}
}

// @TestID: VAL-BASIC-005 F-011-05, VAL-BASIC-006 F-011-06
func TestEnumDefinition(t *testing.T) {
	schema := "\n#! enum(State) [active, inactive]\n#! enumSet(Rights) [read, write]\n#! { /status = enum:State, /rights = enumSet:Rights }"
	doc := mustParse(t, "{status=|active| rights=|read|write|}"+schema)
	if err := mustParse(t, serialize(t, doc)).Validate(); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"{status=|pending|}", "{rights=|read|unknown|}", "{status='active'}"} {
		if mustParse(t, bad+schema).Validate() == nil {
			t.Fatal(bad)
		}
	}
	if mustParse(t, "{x=|unknown|} #! { /x=enum:Missing }").Validate() == nil {
		t.Fatal("unknown enum type")
	}
}

// @TestID: VAL-NESTED-001 F-011-09, VAL-COMPLEX-001 F-011-10, VAL-COMPLEX-003 F-011-17,
// VAL-EDGE-001 F-011-20, VAL-COMPLEX-005 F-011-21, VAL-ERROR-001 F-011-22
func TestValidationPaths(t *testing.T) {
	schema := "\n#! { /servers/*/port=int(required,range(1,65535)) /details/age=int(required,min(0)) /2024=string(required) }\n#! {(user) /name=string(required) }"
	for _, servers := range []string{"{primary={port=443} backup={port=8443}}", "[{port=80}]"} {
		doc := mustParse(t, "{servers="+servers+" details={age=30} 2024='abc' {(user) name='Jane'}}"+schema)
		if err := doc.Validate(); err != nil {
			t.Fatal(err)
		}
	}
	doc := mustParse(t, "{servers={primary={port=0} backup={}} details={age=-1} team=[{(user)}] {(user)}}"+schema)
	err := doc.Validate()
	if err == nil {
		t.Fatal("no validation error")
	}
	for _, part := range []string{"/servers/primary/port", "/servers/backup/port", "/details/age", "/2024", "/team/0/name", "/_children/0/name"} {
		if !strings.Contains(err.Error(), part) {
			t.Error(err)
		}
	}
	if mustParse(t, "[{(user)}]"+schema).Validate() == nil {
		t.Fatal("array root")
	}
}

// @TestID: VAL-COMPLEX-002 F-011-16
func TestDefaults(t *testing.T) {
	doc := mustParse(t, "[{(item)}, {(item) count=10}] #! {(item) /status=string(default('active')), /count=int(default(0)), /enabled=bool(default(true)), /tags=array(default(['demo'])), /rights=enumSet(default(|a|b|))}")
	if err := doc.Validate(); err != nil {
		t.Fatal(err)
	}
	first := doc.Array[0].(*ton.Object).Properties
	second := doc.Array[1].(*ton.Object).Properties
	first["tags"].([]any)[0] = "test"
	if first["status"] != "active" || first["count"] != int64(0) || first["enabled"] != true || second["count"] != int64(10) || second["tags"].([]any)[0] != "demo" {
		t.Fatal(doc.Data())
	}
	if back := mustParse(t, serialize(t, doc)); back.Validate() != nil || !reflect.DeepEqual(doc.Data(), back.Data()) {
		t.Fatal(back.Data())
	}
}

// @TestID: PRS-ERROR-101 F-012-06
func TestMalformedSchema(t *testing.T) {
	for _, schema := range []string{
		"enum", "enum()", "enum(State", "enum(State)", "enum(State) [a", "enum(State) [a] #! enum(State) [b]",
		"{()}", "{(user}", "{/}", "{/x}", "{/x=}", "{/x=array:}", "{/x=int(min(}", "{/x=int(min(1)}",
		"{/x=string(unknown)}", "{/x=string(min)}", "{/x=string(min('oops'))}", "{/x=int(max(4,7))}",
		"{/x=string(pattern(9))}", "{/x=string(pattern('['))}", "{/x=string(format(y))}", "{/x=object(default({}))}",
		"{/x=array(default([{}]))}", "{" + strings.Repeat("/x", 513) + "=int}", "{/x=" + strings.Repeat("array:", 175) + "int}",
	} {
		if _, err := ton.Parse("{} #! " + schema); err == nil {
			t.Errorf("accepted: %q", schema)
		}
	}
}
