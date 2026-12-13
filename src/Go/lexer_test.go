package ton

import "testing"

// @TestID: LEX-COMPLEX-001 F-005-06, MLS-COMPLEX-001 F-006-03
func TestLexer(t *testing.T) {
	tokens, comments, err := tokenize("// first\r\n{ name='a\\'b', id=\"\\ud83d\\ude00\", text='''\n  line one\n    next\n\n  end\n''' } /* tail */")
	if err != nil || len(comments) != 2 || tokens[3].text != "a'b" || tokens[7].text != "😀" || tokens[11].text != "line one\n  next\n\nend" {
		t.Fatalf("%v %q %v", tokens, comments, err)
	}
}
