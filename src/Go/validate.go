package ton

import (
	"errors"
	"fmt"
	"math"
	"math/big"
	"net/mail"
	"net/url"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type validator struct {
	doc    *Document
	issues []error
}

// Validate checks embedded schema rules, applies missing defaults and
// returns all violations with their document paths. No files are loaded.
func (d *Document) Validate() error {
	if err := d.checkTree(); err != nil {
		return err
	}
	v := validator{doc: d}
	if d.Root != nil {
		v.visit(d.Root, "", 0)
	} else {
		for _, s := range d.schemas {
			if s.class != "" {
				continue
			}
			for _, f := range s.fields {
				if f.path[0] != "*" {
					v.issue("/"+strings.Join(f.path, "/"), "expected an object root")
					continue
				}
				v.resolve(d.Array, "", f, f.path)
			}
		}
		v.visit(d.Array, "", 0)
	}
	return errors.Join(v.issues...)
}

func (v *validator) issue(path, message string) {
	v.issues = append(v.issues, fmt.Errorf("%s: %s", path, message))
}

func (v *validator) visit(value any, path string, depth int) {
	if depth > maxDepth {
		v.issue(path, "cyclic or excessively nested TON value")
		return
	}
	switch x := value.(type) {
	case *Object:
		if x == nil {
			v.issue(path, "nil object")
			return
		}
		for _, s := range v.doc.schemas {
			if s.class == "" && depth != 0 || s.class != "" && s.class != x.ClassName {
				continue
			}
			for _, f := range s.fields {
				v.resolve(x, path, f, f.path)
			}
		}
		for _, key := range sortedKeys(x.Properties) {
			if kind := x.Types[key]; kind != "" && !v.matches(x.Properties[key], kind) {
				v.issue(path+"/"+key, "expected "+kind)
			}
			v.visit(x.Properties[key], path+"/"+key, depth+1)
		}
		for i, child := range x.Children {
			v.visit(child, path+"/_children/"+strconv.Itoa(i), depth+1)
		}
	case []any:
		for i, item := range x {
			v.visit(item, path+"/"+strconv.Itoa(i), depth+1)
		}
	}
}

func (v *validator) resolve(parent any, path string, f field, parts []string) {
	name := parts[0]
	if name == "*" {
		switch x := parent.(type) {
		case *Object:
			if x != nil {
				for _, key := range sortedKeys(x.Properties) {
					v.check(x.Properties[key], path+"/"+key, f, parts[1:])
				}
			}
		case []any:
			for i, item := range x {
				v.check(item, path+"/"+strconv.Itoa(i), f, parts[1:])
			}
		default:
			v.issue(path, "wildcard requires object or array")
		}
		return
	}
	obj, ok := parent.(*Object)
	var value any
	var found bool
	if items, ok := parent.([]any); ok {
		idx, err := strconv.Atoi(name)
		if err == nil && idx >= 0 && idx < len(items) {
			value, found = items[idx], true
		}
	}
	if ok && obj != nil {
		value, found = obj.Properties[name]
		if !found && len(parts) == 1 {
			for _, rule := range f.rules {
				if strings.EqualFold(rule.name, "default") {
					if obj.Properties == nil {
						obj.Properties = map[string]any{}
					}
					value, found = copyDefault(rule.args[0]), true
					obj.Properties[name] = value
					break
				}
			}
		}
	}
	if !found {
		for _, rule := range f.rules {
			if strings.EqualFold(rule.name, "required") {
				v.issue(path+"/"+strings.Join(parts, "/"), "required property is missing")
				break
			}
		}
		return
	}
	v.check(value, path+"/"+name, f, parts[1:])
}

func copyDefault(value any) any {
	switch x := value.(type) {
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			out[i] = copyDefault(item)
		}
		return out
	case EnumSet:
		return slices.Clone(x)
	default:
		return x
	}
}

func (v *validator) check(value any, path string, f field, parts []string) {
	if len(parts) > 0 {
		v.resolve(value, path, f, parts)
		return
	}
	if !v.matches(value, f.kind) {
		v.issue(path, "expected "+f.kind)
		return
	}
	for _, rule := range f.rules {
		if !rule.accepts(value) {
			v.issue(path, "failed "+rule.name)
		}
	}
}

func numeric(value any) (float64, bool) {
	switch n := value.(type) {
	case float64:
		return n, !math.IsInf(n, 0) && !math.IsNaN(n)
	case int, int8, int16, int32, int64:
		return float64(reflect.ValueOf(n).Int()), true
	default:
		return 0, false
	}
}

func (v *validator) matches(value any, kind string) bool {
	base, sub, typed := strings.Cut(kind, ":")
	switch strings.ToLower(base) {
	case "array":
		items, ok := value.([]any)
		if !ok {
			return false
		}
		if typed {
			for _, item := range items {
				if !v.matches(item, sub) {
					return false
				}
			}
		}
		return true
	case "enum", "enumset":
		set := strings.EqualFold(base, "enumset")
		var values EnumSet
		switch x := value.(type) {
		case Enum:
			values = EnumSet{string(x)}
		case EnumSet:
			if !set {
				return false
			}
			values = x
		default:
			return false
		}
		if typed {
			def, ok := v.doc.enums[sub]
			if !ok || def.set != set {
				return false
			}
			for _, name := range values {
				if !slices.Contains(def.values, name) {
					return false
				}
			}
		}
		return true
	case "object":
		o, ok := value.(*Object)
		return ok && o != nil && (!typed || o.ClassName == sub)
	}
	if typed {
		return false
	}
	text, isString := value.(string)
	switch strings.ToLower(base) {
	case "any":
		return true
	case "string":
		return isString
	case "int", "integer":
		_, number := numeric(value)
		_, floating := value.(float64)
		return number && !floating
	case "float", "double", "number":
		_, ok := numeric(value)
		return ok
	case "bool", "boolean":
		_, ok := value.(bool)
		return ok
	case "guid":
		if id, ok := value.(GUID); ok {
			text = string(id)
		}
		return guidPattern.MatchString(text)
	case "date", "datetime":
		_, stamp := time.Parse(time.RFC3339, text)
		_, day := time.Parse(time.DateOnly, text)
		return stamp == nil || day == nil
	case "undefined":
		_, ok := value.(Undefined)
		return ok
	case "null":
		return value == nil
	default:
		obj, ok := value.(*Object)
		return ok && obj != nil && obj.ClassName == kind
	}
}

func (c constraint) accepts(value any) bool {
	name := strings.ToLower(c.name)
	switch name {
	case "default":
		return true
	case "required", "notnull":
		_, undefined := value.(Undefined)
		return value != nil && !undefined
	case "nonempty":
		switch x := value.(type) {
		case string:
			return x != ""
		case []any:
			return len(x) > 0
		case EnumSet:
			return len(x) > 0
		}
		return false
	case "unique", "sorted", "count", "mincount", "maxcount":
		items, ok := value.([]any)
		if !ok {
			return false
		}
		switch name {
		case "unique":
			for i, item := range items {
				for _, other := range items[:i] {
					if reflect.DeepEqual(item, other) {
						return false
					}
				}
			}
			return true
		case "sorted":
			for i := 1; i < len(items); i++ {
				if !ordered(items[i-1], items[i]) {
					return false
				}
			}
			return true
		default:
			return c.bounds(name, float64(len(items)))
		}
	}
	if items, ok := value.([]any); ok {
		for _, item := range items {
			if !c.accepts(item) {
				return false
			}
		}
		return true
	}
	if text, ok := value.(string); ok {
		switch name {
		case "pattern":
			return c.pattern.MatchString(text)
		case "format":
			if c.args[0] == "email" {
				addr, err := mail.ParseAddress(text)
				return err == nil && addr.Address == text
			}
			u, err := url.ParseRequestURI(text)
			return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Hostname() != ""
		case "length", "minlength", "maxlength":
			return c.bounds(name, float64(utf8.RuneCountInString(text)))
		}
	}
	n, ok := numeric(value)
	if !ok {
		return false
	}
	switch name {
	case "positive":
		return n > 0
	case "negative":
		return n < 0
	case "nonnegative":
		return n >= 0
	case "nonpositive":
		return n <= 0
	case "min", "max", "range":
		return c.bounds(name, value)
	}
	return false
}

func ordered(a, b any) bool {
	if x, ok := a.(string); ok {
		y, ok := b.(string)
		return ok && x <= y
	}
	x, y := precise(a), precise(b)
	return x != nil && y != nil && x.Cmp(y) <= 0
}

// Keep every bit of int64 bounds, including above the exact float64 range.
func precise(value any) *big.Float {
	switch n := value.(type) {
	case int, int8, int16, int32, int64:
		return new(big.Float).SetInt64(reflect.ValueOf(n).Int())
	case float64:
		if !math.IsNaN(n) && !math.IsInf(n, 0) {
			return big.NewFloat(n)
		}
	}
	return nil
}

func (c constraint) bounds(name string, n any) bool {
	limit := c.args[0]
	switch name {
	case "min", "mincount", "minlength":
		return ordered(limit, n)
	case "max", "maxcount", "maxlength":
		return ordered(n, limit)
	case "range":
		return ordered(limit, n) && ordered(n, c.args[1])
	default:
		return ordered(limit, n) && ordered(n, limit)
	}
}
