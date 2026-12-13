// TON-4. Exercise the Go module from a separate consumer with a local replacement.
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"

	ton "github.com/DevPossible/devpossible-ton/src/Go"
)

type request struct {
	Source string
	Edit   *string
}

func consume(input request) map[string]any {
	doc, err := ton.Parse(input.Source, ton.ParseOptions{Strict: true})
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	if input.Edit != nil {
		doc.Root.Properties["id"] = *input.Edit
	}
	text, err := doc.Serialize()
	if err != nil {
		log.Fatal(err)
	}
	return map[string]any{"data": doc.Data(), "valid": doc.Validate() == nil, "text": text}
}

func main() {
	decoder := json.NewDecoder(os.Stdin)
	encoder := json.NewEncoder(os.Stdout)
	for {
		var input request
		if err := decoder.Decode(&input); errors.Is(err, io.EOF) {
			return
		} else if err != nil {
			log.Fatal(err)
		}
		if err := encoder.Encode(consume(input)); err != nil {
			log.Fatal(err)
		}
	}
}
