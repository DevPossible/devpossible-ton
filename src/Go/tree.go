package ton

import "errors"

// Callers can edit document values directly. Check the active recursion
// path before descending into an edited value, including array constraints.
func (d *Document) checkTree() error {
	if d == nil || (d.Root == nil) == (d.Array == nil) {
		return errors.New("expected one document root")
	}
	active := make(map[any]bool)
	for _, value := range d.Header {
		if err := checkValue(active, value, 0); err != nil {
			return err
		}
	}
	if d.Root != nil {
		return checkValue(active, d.Root, 0)
	}
	return checkValue(active, d.Array, 0)
}

type sliceID struct {
	first  *any
	length int
}

func checkValue(active map[any]bool, value any, depth int) error {
	if depth > maxDepth {
		return errors.New("excessively nested TON value")
	}
	switch x := value.(type) {
	case *Object:
		if x == nil {
			return errors.New("nil TON object")
		}
		if active[x] {
			return errors.New("cyclic TON object")
		}
		active[x] = true
		for _, item := range x.Properties {
			if err := checkValue(active, item, depth+1); err != nil {
				return err
			}
		}
		for _, child := range x.Children {
			if err := checkValue(active, child, depth+1); err != nil {
				return err
			}
		}
		delete(active, x)
	case []any:
		if len(x) == 0 {
			return nil
		}
		key := sliceID{&x[0], len(x)}
		if active[key] {
			return errors.New("cyclic TON array")
		}
		active[key] = true
		for _, item := range x {
			if err := checkValue(active, item, depth+1); err != nil {
				return err
			}
		}
		delete(active, key)
	}
	return nil
}
