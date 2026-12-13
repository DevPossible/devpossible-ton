package ton_test

import (
	"reflect"
	"strings"
	"testing"
)

// @TestID: PRS-KEY-101 F-012-07
func TestPortableKeys(t *testing.T) {
	doc := mustParse(t, "{}")
	for _, key := range []string{"@id", "a-b", "enum", "enumset", "TRUE", "FALSE", "Null", "undefined", "001", "é"} {
		doc.Root.Properties[key] = key
		if text := serialize(t, doc); !strings.Contains(text, "'"+key+"' = ") || !reflect.DeepEqual(doc.Data(), mustParse(t, text).Data()) {
			t.Error(text)
		}
	}
}

// @TestID: VAL-COMPLEX-005 F-011-21, VAL-BASIC-004 F-011-04
func TestWildcardsAndPrecision(t *testing.T) {
	for _, input := range []string{
		"[] #! { /id = string(required) }", "[1,'two'] #! { /* = int }",
		"{a=[1,'two']} #! { /a/* = int }",
		"{n=9007199254740992} #! {/n=int(min(9007199254740993))}",
		"{n=9223372036854775807} #! {/n=int(range(0,9223372036854775806))}",
		"{n=[9007199254740993,9007199254740992]} #! {/n=array(sorted)}",
	} {
		if mustParse(t, input).Validate() == nil {
			t.Error(input)
		}
	}
	for _, input := range []string{"[1,2] #! { /* = int }", "{a=[1,2]} #! { /a/* = int }", "{n=9223372036854775807} #! {/n=int(min(9223372036854775807))}"} {
		doc := mustParse(t, input)
		if err := mustParse(t, serialize(t, doc)).Validate(); err != nil {
			t.Fatal(err)
		}
	}
}

// @TestID: EDG-EDGE-017 F-002-45
func TestEditedCycles(t *testing.T) {
	doc := mustParse(t, "{a=[]} #! {/a=array(min(1))}")
	values := make([]any, 2)
	values[0], values[1] = values, values
	for _, value := range []any{values, doc.Root} {
		doc.Root.Properties["a"] = value
		doc.Root.Properties["b"] = value
		if _, err := doc.Serialize(); err == nil || doc.Validate() == nil || doc.Data() != nil {
			t.Fatal("accepted cycle")
		}
	}
}

// @TestID: EDG-ERROR-028 F-002-53
func TestHintTypeMismatch(t *testing.T) {
	if mustParse(t, "{value:int='string'}").Validate() == nil {
		t.Fatal("mismatch accepted")
	}
	if err := mustParse(t, "{items=[1,2]} #! {/items/0=int(required)}").Validate(); err != nil {
		t.Fatal(err)
	}
}
