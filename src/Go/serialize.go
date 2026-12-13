package ton

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

func sortedKeys[T any](m map[string]T) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Data returns a JSON-compatible snapshot of the root. Class and child
// metadata use _className, _instanceId and _children. Undefined maps to null.
// Invalid cyclic or excessively deep documents return nil.
func (d *Document) Data() any {
	if err := d.checkTree(); err != nil {
		return nil
	}
	if d.Root == nil {
		return data(d.Array, 0)
	}
	return data(d.Root, 0)
}

func data(value any, depth int) any {
	if depth > maxDepth {
		return nil
	}
	switch x := value.(type) {
	case *Object:
		if x == nil {
			return nil
		}
		m := make(map[string]any, len(x.Properties))
		if x.ClassName != "" {
			m["_className"] = x.ClassName
		}
		if x.InstanceCount != 0 {
			m["_instanceId"] = x.InstanceCount
		}
		if len(x.Children) > 0 {
			children := make([]any, len(x.Children))
			for i, child := range x.Children {
				children[i] = data(child, depth+1)
			}
			m["_children"] = children
		}
		for k, v := range x.Properties {
			m[k] = data(v, depth+1)
		}
		return m
	case []any:
		values := make([]any, len(x))
		for i, v := range x {
			values[i] = data(v, depth+1)
		}
		return values
	case Undefined:
		return nil
	case GUID:
		return string(x)
	case Enum:
		return string(x)
	case EnumSet:
		return append([]string{}, x...)
	default:
		return x
	}
}

// Serialize renders canonical equals assignments, including comments,
// header metadata and embedded schemas.
func (d *Document) Serialize() (string, error) { return d.render(false) }

// Format parses an input and produces indented or compact TON.
func Format(source string, pretty bool) (string, error) {
	doc, err := Parse(source)
	if err != nil {
		return "", err
	}
	return doc.render(pretty)
}

func (d *Document) render(pretty bool) (string, error) {
	if err := d.checkTree(); err != nil {
		return "", err
	}
	var b strings.Builder
	for _, c := range d.Comments {
		b.WriteString(c)
		b.WriteByte('\n')
	}
	if len(d.Header) > 0 {
		b.WriteString("#@ ")
		keys := sortedKeys(d.Header)
		for i, key := range keys {
			if key == "tonVersion" {
				copy(keys[1:i+1], keys[:i])
				keys[0] = key
				break
			}
		}
		for i, k := range keys {
			if !namePattern.MatchString(k) || strings.HasPrefix(k, "@") {
				return "", errors.New("invalid header name")
			}
			if i > 0 {
				b.WriteString(", ")
			}
			if k != "tonVersion" {
				b.WriteByte('@')
			}
			b.WriteString(k + " = ")
			if err := writeValue(&b, d.Header[k], 0, false); err != nil {
				return "", err
			}
		}
		b.WriteByte('\n')
	} else if pretty {
		b.WriteString("#@ tonVersion = '1'\n")
	}
	if pretty {
		b.WriteByte('\n')
	}
	var value any = d.Root
	if d.Root == nil {
		value = d.Array
	}
	if err := writeValue(&b, value, 0, pretty); err != nil {
		return "", err
	}
	for _, name := range sortedKeys(d.enums) {
		def := d.enums[name]
		kind := "enum"
		if def.set {
			kind = "enumSet"
		}
		fmt.Fprintf(&b, "\n#! %s(%s) [%s]", kind, name, strings.Join(def.values, ", "))
	}
	for _, schema := range d.schemas {
		b.WriteString("\n#! {")
		if schema.class != "" {
			b.WriteString("(" + schema.class + ")")
		}
		for i, f := range schema.fields {
			if i > 0 {
				b.WriteByte(',')
			}
			b.WriteString(" /" + strings.Join(f.path, "/") + " = " + f.kind)
			if len(f.rules) > 0 {
				b.WriteByte('(')
				for j, rule := range f.rules {
					if j > 0 {
						b.WriteString(", ")
					}
					b.WriteString(rule.name)
					if len(rule.args) > 0 {
						b.WriteByte('(')
						if err := writeList(&b, rule.args, 0, false); err != nil {
							return "", err
						}
						b.WriteByte(')')
					}
				}
				b.WriteByte(')')
			}
		}
		b.WriteString(" }")
	}
	return b.String(), nil
}

func quoted(s string) string {
	raw, _ := json.Marshal(s)
	text := string(raw[1 : len(raw)-1])
	return "'" + strings.ReplaceAll(text, "'", "\\'") + "'"
}

func keyText(key string) string {
	if namePattern.MatchString(key) && utf8.RuneCountInString(key) == len(key) && !strings.ContainsAny(key, "@-") && !(key[0] >= '0' && key[0] <= '9') {
		switch strings.ToLower(key) {
		case "true", "false", "null", "undefined", "enum", "enumset":
		default:
			return key
		}
	}
	return quoted(key)
}

func writeList(b *strings.Builder, items []any, depth int, pretty bool) error {
	for i, v := range items {
		if i > 0 {
			b.WriteString(", ")
		}
		if err := writeValue(b, v, depth+1, pretty); err != nil {
			return err
		}
	}
	return nil
}

func writeValue(b *strings.Builder, value any, depth int, pretty bool) error {
	if depth > maxDepth {
		return errors.New("cyclic or excessively nested TON value")
	}
	switch x := value.(type) {
	case nil:
		b.WriteString("null")
	case Undefined:
		b.WriteString("undefined")
	case bool:
		b.WriteString(strconv.FormatBool(x))
	case int, int8, int16, int32, int64:
		fmt.Fprint(b, x)
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return errors.New("non-finite number")
		}
		text := strconv.FormatFloat(x, 'g', -1, 64)
		if !strings.ContainsAny(text, ".eE") {
			text += ".0"
		}
		b.WriteString(text)
	case string:
		if !utf8.ValidString(x) {
			return errors.New("invalid UTF-8 in string")
		}
		b.WriteString(quoted(x))
	case GUID:
		if !guidPattern.MatchString(string(x)) {
			return errors.New("invalid GUID")
		}
		b.WriteString(string(x))
	case Enum:
		if !namePattern.MatchString(string(x)) {
			return errors.New("invalid enum name")
		}
		b.WriteString("|" + string(x) + "|")
	case EnumSet:
		for _, name := range x {
			if !namePattern.MatchString(name) {
				return errors.New("invalid enum set")
			}
		}
		b.WriteString("|" + strings.Join(x, "|") + "|")
	case []any:
		b.WriteByte('[')
		if err := writeList(b, x, depth, pretty); err != nil {
			return err
		}
		b.WriteByte(']')
	case *Object:
		return writeObject(b, x, depth, pretty)
	default:
		return fmt.Errorf("unsupported TON value %T", value)
	}
	return nil
}

func writeObject(b *strings.Builder, obj *Object, depth int, pretty bool) error {
	if obj == nil {
		return errors.New("nil TON object")
	}
	b.WriteByte('{')
	if obj.ClassName != "" {
		if !namePattern.MatchString(obj.ClassName) || obj.InstanceCount < 0 {
			return errors.New("invalid class name or count")
		}
		b.WriteString("(" + obj.ClassName)
		if obj.InstanceCount > 0 {
			fmt.Fprintf(b, ":%d", obj.InstanceCount)
		}
		b.WriteByte(')')
	}
	indent := ""
	if pretty {
		indent = strings.Repeat("    ", depth)
	}
	first := true
	sep := func() {
		if !first {
			b.WriteByte(',')
		}
		if pretty {
			b.WriteString("\n" + indent + "    ")
		} else if !first || obj.ClassName != "" {
			b.WriteByte(' ')
		}
		first = false
	}
	added := make(map[string]bool, len(obj.order))
	keys := make([]string, 0, len(obj.Properties))
	for _, key := range obj.order {
		if _, ok := obj.Properties[key]; ok {
			keys = append(keys, key)
			added[key] = true
		}
	}
	start := len(keys)
	for k := range obj.Properties {
		if !added[k] {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys[start:])
	for _, key := range keys {
		if !utf8.ValidString(key) {
			return errors.New("invalid UTF-8 in property name")
		}
		sep()
		b.WriteString(keyText(key))
		if annotation := obj.Types[key]; annotation != "" {
			if !namePattern.MatchString(annotation) {
				return errors.New("invalid type annotation")
			}
			b.WriteString(":" + annotation)
		}
		b.WriteString(" = ")
		value := obj.Properties[key]
		hint := obj.Hints[key]
		if pretty && hint == 0 {
			switch value.(type) {
			case string:
				hint = '$'
			case int, int64, float64:
				hint = '%'
			case GUID:
				hint = '&'
			case []any:
				hint = '^'
			}
		}
		if hint != 0 {
			if strings.IndexByte("$%&^", hint) < 0 {
				return errors.New("invalid type hint")
			}
			b.WriteByte(hint)
		}
		if err := writeValue(b, value, depth+1, pretty); err != nil {
			return err
		}
	}
	for _, child := range obj.Children {
		sep()
		if err := writeValue(b, child, depth+1, pretty); err != nil {
			return err
		}
	}
	if pretty && !first {
		b.WriteString("\n" + indent)
	}
	b.WriteByte('}')
	return nil
}
