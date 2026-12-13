package ton

import (
	"fmt"
	"regexp"
	"strings"
)

type schema struct {
	class  string
	fields []field
}
type enumDef struct {
	set    bool
	values []string
}
type field struct {
	path  []string
	kind  string
	rules []constraint
}
type constraint struct {
	name    string
	args    []any
	pattern *regexp.Regexp
}

func (p *parser) readSchema(doc *Document) error {
	if p.current().kind == 'a' && (p.current().text == "enum" || p.current().text == "enumSet") {
		def := enumDef{set: p.pop().text == "enumSet"}
		if err := p.expect('('); err != nil {
			return err
		}
		name, err := p.name()
		if err != nil {
			return err
		}
		if err = p.expect(')'); err != nil {
			return err
		}
		if err = p.expect('['); err != nil {
			return err
		}
		for {
			if p.current().kind != 'a' || !enumName.MatchString(p.current().text) {
				return p.fail("expected enum member name")
			}
			def.values = append(def.values, p.pop().text)
			if !p.take(',') {
				break
			}
		}
		if err = p.expect(']'); err != nil {
			return err
		}
		if doc.enums == nil {
			doc.enums = make(map[string]enumDef)
		}
		if _, duplicate := doc.enums[name]; duplicate {
			return p.fail("duplicate enum definition")
		}
		doc.enums[name] = def
		return nil
	}
	if err := p.expect('{'); err != nil {
		return err
	}
	var s schema
	if p.take('(') {
		class, err := p.name()
		if err != nil {
			return err
		}
		if err := p.expect(')'); err != nil {
			return err
		}
		s.class = class
	}
	for !p.take('}') {
		f, err := p.readField()
		if err != nil {
			return err
		}
		s.fields = append(s.fields, f)
		p.take(',')
	}
	doc.schemas = append(doc.schemas, s)
	return nil
}

var enumName = regexp.MustCompile("^[a-zA-Z_][a-zA-Z0-9_-]*$")

func (p *parser) readField() (field, error) {
	var f field
	for p.take('/') {
		if p.current().kind == 'a' && p.current().text == "*" {
			f.path = append(f.path, p.pop().text)
		} else {
			name, err := p.name()
			if err != nil {
				return f, err
			}
			f.path = append(f.path, name)
		}
		if len(f.path) > maxDepth {
			return f, p.fail("schema path too deep")
		}
	}
	if len(f.path) == 0 {
		return f, p.fail("expected /property schema path")
	}
	if err := p.expect('='); err != nil {
		return f, err
	}
	kind, err := p.name()
	if err != nil {
		return f, err
	}
	f.kind = kind
	for p.take(':') {
		next, err := p.name()
		if err != nil {
			return f, err
		}
		f.kind += ":" + next
		if len(f.kind) > 1024 {
			return f, p.fail("schema type too deep")
		}
	}
	if p.take('(') {
		for {
			rule, err := p.readConstraint()
			if err != nil {
				return f, err
			}
			f.rules = append(f.rules, rule)
			if !p.take(',') {
				break
			}
		}
		if err := p.expect(')'); err != nil {
			return f, err
		}
	}
	return f, nil
}

func (p *parser) readConstraint() (constraint, error) {
	var c constraint
	if p.current().kind != 'a' || !enumName.MatchString(p.current().text) {
		return c, p.fail("expected validation rule name")
	}
	c.name = p.pop().text
	if p.take('(') {
		for {
			value, err := p.value(1)
			if err != nil {
				return c, err
			}
			c.args = append(c.args, value)
			if !p.take(',') {
				break
			}
		}
		if err := p.expect(')'); err != nil {
			return c, err
		}
	}
	arity := 0
	switch strings.ToLower(c.name) {
	case "required", "notnull", "nonempty", "unique", "positive", "nonnegative", "negative", "nonpositive", "sorted":
	case "min", "max", "minlength", "maxlength", "length", "mincount", "maxcount", "count", "default", "pattern", "format":
		arity = 1
	case "range":
		arity = 2
	default:
		return c, p.fail("unsupported validation rule " + c.name)
	}
	if len(c.args) != arity {
		return c, p.fail(fmt.Sprintf("%s expects %d argument(s)", c.name, arity))
	}
	switch strings.ToLower(c.name) {
	case "pattern":
		pattern, ok := c.args[0].(string)
		if !ok {
			return c, p.fail("expected pattern string")
		}
		compiled, err := regexp.Compile(pattern)
		if err != nil {
			return c, p.fail("invalid pattern")
		}
		c.pattern = compiled
	case "format":
		if c.args[0] != "email" && c.args[0] != "url" {
			return c, p.fail("unsupported string format")
		}
	case "default":
		if !validDefault(c.args[0]) {
			return c, p.fail("object defaults are unsupported")
		}
	default:
		for _, arg := range c.args {
			if _, ok := numeric(arg); !ok {
				return c, p.fail("expected numeric constraint argument")
			}
		}
	}
	return c, nil
}

func validDefault(value any) bool {
	switch x := value.(type) {
	case *Object:
		return false
	case []any:
		for _, item := range x {
			if !validDefault(item) {
				return false
			}
		}
	}
	return true
}
