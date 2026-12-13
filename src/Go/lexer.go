package ton

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// ParseError identifies the first syntax error by its one-based line and column.
type ParseError struct {
	Line, Column int
	Message      string
}

func (e *ParseError) Error() string {
	return fmt.Sprintf("line %d, column %d: %s", e.Line, e.Column, e.Message)
}

func syntax(src string, pos int, message string) error {
	prefix := src[:pos]
	return &ParseError{1 + strings.Count(prefix, "\n"), 1 + utf8.RuneCountInString(prefix[strings.LastIndexByte(prefix, '\n')+1:]), message}
}

type token struct {
	kind byte // 'a' = atom, 's' = quoted text, 0 = end, otherwise punctuation
	text string
	pos  int
}

const delimiters = "{}[](),=:/|$%&^'\"#"

var guidPattern = regexp.MustCompile("(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")
var namePattern = regexp.MustCompile("^@?[\\pL\\pN_][\\pL\\pN_-]*$")
var wildcardPath = regexp.MustCompile("^/\\*(/|\\s*=)")

func tokenize(src string) ([]token, []string, error) {
	var tokens []token
	var comments []string
	for i := 0; i < len(src); {
		rest := src[i:]
		r, n := utf8.DecodeRuneInString(rest)
		if unicode.IsSpace(r) {
			i += n
			continue
		}
		start := i
		c := src[i]
		switch {
		case strings.HasPrefix(rest, "//"):
			size := strings.IndexAny(rest, "\r\n")
			if size < 0 {
				size = len(rest)
			}
			comments = append(comments, rest[:size])
			i += size
		case strings.HasPrefix(rest, "/*") && !wildcardPath.MatchString(rest):
			end := strings.Index(rest[2:], "*/")
			if end < 0 {
				return nil, nil, syntax(src, i, "unterminated block comment")
			}
			i += end + 4
			comments = append(comments, src[start:i])
		case c == '\'' || c == '"':
			value, end, err := readString(src, start)
			if err != nil {
				return nil, nil, err
			}
			tokens = append(tokens, token{'s', value, start})
			i = end
		case c == '{' && len(rest) >= 38 && rest[37] == '}' && guidPattern.MatchString(rest[1:37]):
			tokens = append(tokens, token{'a', rest[1:37], i})
			i += 38
		case strings.HasPrefix(rest, "#!") || strings.HasPrefix(rest, "#@"):
			tokens = append(tokens, token{rest[1], rest[:2], i})
			i += 2
		case strings.IndexByte(delimiters, c) >= 0:
			tokens = append(tokens, token{c, rest[:1], i})
			i++
		default:
			for i < len(src) {
				r, n = utf8.DecodeRuneInString(src[i:])
				if unicode.IsSpace(r) || strings.IndexByte(delimiters, src[i]) >= 0 {
					break
				}
				i += n
			}
			tokens = append(tokens, token{'a', src[start:i], start})
		}
	}
	return append(tokens, token{pos: len(src)}), comments, nil
}

// TON supports both quote styles. Normalize the delimiters and use the
// standard JSON decoder for escaped Unicode, including surrogate pairs.
func readString(src string, start int) (string, int, error) {
	quote := src[start]
	marker := src[start : start+1]
	if triple := strings.Repeat(marker, 3); strings.HasPrefix(src[start:], triple) {
		marker = triple
	}
	i := start + len(marker)
	var raw strings.Builder
	raw.WriteByte('"')
	for i < len(src) {
		if strings.HasPrefix(src[i:], marker) {
			raw.WriteByte('"')
			var text string
			if err := json.Unmarshal([]byte(raw.String()), &text); err != nil {
				return "", 0, syntax(src, start, "invalid string escape")
			}
			if len(marker) == 3 {
				text = dedent(text)
			}
			return text, i + len(marker), nil
		}
		switch src[i] {
		case '\\':
			if i+1 >= len(src) {
				return "", 0, syntax(src, start, "incomplete escape")
			}
			i++
			if src[i] != '\'' {
				raw.WriteByte('\\')
			}
			raw.WriteByte(src[i])
		case '"':
			raw.WriteString("\\\"")
		case '\n', '\r', '\t':
			if len(marker) == 1 {
				return "", 0, syntax(src, i, "unescaped whitespace in string")
			}
			switch src[i] {
			case '\n':
				raw.WriteString("\\n")
			case '\t':
				raw.WriteString("\\t")
			case '\r':
				if i+1 == len(src) || src[i+1] != '\n' {
					raw.WriteString("\\n")
				}
			}
		default:
			raw.WriteByte(src[i])
		}
		i++
	}
	return "", 0, syntax(src, start, "unterminated "+string(quote)+" string")
}

func dedent(text string) string {
	lines := strings.Split(text, "\n")
	if len(lines) == 1 {
		return text
	}
	for len(lines) > 0 && strings.TrimSpace(lines[0]) == "" {
		lines = lines[1:]
	}
	if len(lines) == 0 {
		return strings.Repeat("\n", strings.Count(text, "\n"))
	}
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	width := len(text)
	for _, line := range lines {
		if strings.TrimSpace(line) != "" {
			width = min(width, len(line)-len(strings.TrimLeft(line, " \t")))
		}
	}
	for i, line := range lines {
		if strings.TrimSpace(line) == "" {
			lines[i] = ""
		} else {
			lines[i] = line[width:]
		}
	}
	return strings.Join(lines, "\n")
}
