// Package ton parses, validates and formats Text Object Notation.
package ton

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Object keeps the original field order for serialization. New keys are sorted.
type Object struct {
	ClassName     string
	InstanceCount int
	Properties    map[string]any
	Children      []*Object
	Hints         map[string]byte
	Types         map[string]string
	order         []string
}

// GUID is an unquoted TON identifier.
type GUID string

// Enum is a single pipe-delimited enum value.
type Enum string

// EnumSet is an ordered collection of enum values.
type EnumSet []string

// Undefined distinguishes an explicit undefined from null (nil).
type Undefined struct{}

// Document has either an object Root or a non-nil Array. Comments are stored
// in source order independently of the semantic data.
type Document struct {
	Root     *Object
	Array    []any
	Header   map[string]any
	Comments []string
	schemas  []schema
	enums    map[string]enumDef
}

// ParseOptions controls strict duplicate checking and container nesting.
// MaxDepth zero means 100. The maximum supported depth is 512.
type ParseOptions struct {
	Strict   bool
	MaxDepth int
}

const maxDepth = 512

type parser struct {
	src    string
	tokens []token
	opts   ParseOptions
}

func (p *parser) current() token { return p.tokens[0] }
func (p *parser) pop() token     { t := p.current(); p.tokens = p.tokens[1:]; return t }
func (p *parser) take(kind byte) bool {
	if p.current().kind != kind {
		return false
	}
	p.pop()
	return true
}
func (p *parser) fail(message string) error { return syntax(p.src, p.current().pos, message) }
func (p *parser) expect(kind byte) error {
	if !p.take(kind) {
		return p.fail(fmt.Sprintf("unexpected token, expected %q", kind))
	}
	return nil
}

func (p *parser) name() (string, error) {
	if t := p.current(); t.kind != 'a' || !namePattern.MatchString(t.text) {
		return "", p.fail("expected identifier")
	}
	return p.pop().text, nil
}

// Parse reads one TON document. Missing property assignments, malformed
// schemas and trailing content are errors independently of Strict.
func Parse(source string, options ...ParseOptions) (*Document, error) {
	var opts ParseOptions
	if len(options) > 1 {
		return nil, errors.New("expected at most one ParseOptions")
	}
	if len(options) == 1 {
		opts = options[0]
	}
	if opts.MaxDepth == 0 {
		opts.MaxDepth = 100
	}
	if opts.MaxDepth < 1 || opts.MaxDepth > maxDepth {
		return nil, errors.New("MaxDepth must be between 1 and 512")
	}
	if !utf8.ValidString(source) {
		return nil, errors.New("invalid UTF-8")
	}
	source = strings.TrimPrefix(source, "\ufeff")
	tokens, comments, err := tokenize(source)
	if err != nil {
		return nil, err
	}
	p := parser{source, tokens, opts}
	doc := &Document{Comments: comments}
	if p.take('@') {
		doc.Header = make(map[string]any)
		for {
			key, err := p.name()
			if err != nil {
				return nil, err
			}
			key = strings.TrimPrefix(key, "@")
			if err := p.expect('='); err != nil {
				return nil, err
			}
			x, err := p.value(1)
			if err != nil {
				return nil, err
			}
			if _, exists := doc.Header[key]; exists && opts.Strict {
				return nil, p.fail("duplicate header attribute")
			}
			doc.Header[key] = x
			if !p.take(',') {
				break
			}
		}
	}
	switch p.current().kind {
	case '{':
		doc.Root, err = p.object(1)
	case '[':
		doc.Array, err = p.array(1)
	default:
		return nil, p.fail("expected an object or array")
	}
	if err != nil {
		return nil, err
	}
	for p.take('!') {
		if err := p.readSchema(doc); err != nil {
			return nil, err
		}
	}
	if p.current().kind != 0 {
		return nil, p.fail("unexpected content after document")
	}
	return doc, nil
}

func (p *parser) object(depth int) (*Object, error) {
	if depth > p.opts.MaxDepth {
		return nil, p.fail("maximum nesting depth exceeded")
	}
	p.pop()
	obj := &Object{Properties: make(map[string]any)}
	if p.take('(') {
		name, err := p.name()
		if err != nil {
			return nil, err
		}
		obj.ClassName = name
		if p.take(':') {
			count, err := strconv.Atoi(p.current().text)
			if p.current().kind != 'a' || err != nil || count < 1 {
				return nil, p.fail("invalid instance count")
			}
			obj.InstanceCount = count
			p.pop()
		}
		if err := p.expect(')'); err != nil {
			return nil, err
		}
	}
	for !p.take('}') {
		if p.current().kind == '{' {
			child, err := p.object(depth + 1)
			if err != nil {
				return nil, err
			}
			obj.Children = append(obj.Children, child)
		} else {
			if err := p.property(obj, depth); err != nil {
				return nil, err
			}
		}
		p.take(',')
	}
	return obj, nil
}

func (p *parser) property(obj *Object, depth int) error {
	key := p.current()
	if key.kind != 's' && (key.kind != 'a' || !namePattern.MatchString(key.text)) {
		return p.fail("expected property name")
	}
	_, duplicate := obj.Properties[key.text]
	if duplicate && p.opts.Strict {
		return p.fail("duplicate property " + strconv.Quote(key.text))
	}
	p.pop()
	var annotation string
	if p.take(':') {
		// A TON type annotation has an equals sign after it. A JSON
		// member has its value immediately after the colon.
		if p.current().kind == 'a' && p.tokens[1].kind == '=' {
			var err error
			annotation, err = p.name()
			if err != nil {
				return err
			}
			p.pop()
		}
	} else if err := p.expect('='); err != nil {
		return err
	}
	var hint byte
	if kind := p.current().kind; strings.IndexByte("$%&^", kind) >= 0 {
		hint = p.pop().kind
		if strings.IndexByte("$%&^", p.current().kind) >= 0 {
			return p.fail("multiple type hints")
		}
	}
	value, err := p.value(depth + 1)
	if err != nil {
		return err
	}
	if !duplicate {
		obj.order = append(obj.order, key.text)
	}
	obj.Properties[key.text] = value
	if annotation != "" {
		if obj.Types == nil {
			obj.Types = make(map[string]string)
		}
		obj.Types[key.text] = annotation
	} else {
		delete(obj.Types, key.text)
	}
	if hint != 0 {
		if obj.Hints == nil {
			obj.Hints = make(map[string]byte)
		}
		obj.Hints[key.text] = hint
	} else {
		delete(obj.Hints, key.text)
	}
	return nil
}

func (p *parser) array(depth int) ([]any, error) {
	if depth > p.opts.MaxDepth {
		return nil, p.fail("maximum nesting depth exceeded")
	}
	p.pop()
	items := []any{}
	for !p.take(']') {
		item, err := p.value(depth + 1)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
		if p.take(']') {
			break
		}
		if err := p.expect(','); err != nil {
			return nil, err
		}
	}
	return items, nil
}

func (p *parser) value(depth int) (any, error) {
	if strings.IndexByte("$%&^", p.current().kind) >= 0 {
		p.pop()
	}
	t := p.current()
	switch t.kind {
	case '{':
		return p.object(depth)
	case '[':
		return p.array(depth)
	case 's':
		return p.pop().text, nil
	case '|':
		p.pop()
		set := EnumSet{}
		if p.take('|') {
			return set, nil
		}
		for {
			name, err := p.name()
			if err != nil {
				return nil, err
			}
			set = append(set, name)
			end := p.current().pos
			if err := p.expect('|'); err != nil {
				return nil, err
			}
			if p.current().kind != 'a' || p.current().pos != end+1 {
				break
			}
		}
		if len(set) == 1 {
			return Enum(set[0]), nil
		}
		return set, nil
	case 'a':
		p.pop()
		switch t.text {
		case "true":
			return true, nil
		case "false":
			return false, nil
		case "null":
			return nil, nil
		case "undefined":
			return Undefined{}, nil
		}
		if guidPattern.MatchString(t.text) {
			return GUID(t.text), nil
		}
		if strings.IndexByte("0123456789-+", t.text[0]) >= 0 {
			n, err := number(t.text)
			if err != nil {
				return nil, syntax(p.src, t.pos, "invalid or overflowing number")
			}
			return n, nil
		}
		if namePattern.MatchString(t.text) {
			return t.text, nil
		}
		return nil, syntax(p.src, t.pos, "invalid value")
	default:
		return nil, p.fail("expected value")
	}
}

func number(text string) (any, error) {
	magnitude := strings.TrimPrefix(strings.TrimPrefix(text, "-"), "+")
	if len(magnitude) > 1 && magnitude[0] == '0' && strings.IndexByte("xXbB", magnitude[1]) >= 0 {
		if strings.Contains(text, "_") {
			return nil, errors.New("invalid number")
		}
		return strconv.ParseInt(text, 0, 64)
	}
	if strings.ContainsAny(text, ".eE") {
		if strings.Contains(text, "_") {
			return nil, errors.New("invalid number")
		}
		return strconv.ParseFloat(text, 64)
	}
	return strconv.ParseInt(text, 10, 64)
}
