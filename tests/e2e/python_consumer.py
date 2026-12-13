"""Exercise the public Python API against a batch of shared TON inputs."""

import json
import sys

import devpossible_ton as ton

for line in sys.stdin:
    request = json.loads(line)
    try:
        document = ton.parse(request["source"], ton.TonParseOptions(strict_mode=True))
    except ton.TonParseError as error:
        print(json.dumps({"error": str(error)}))
        continue
    if "edit" in request:
        document.as_object()["id"] = request["edit"]
    print(
        json.dumps(
            {
                "data": document.to_json(),
                "valid": ton.validate(document).is_valid,
                "text": ton.serialize(document),
            },
            allow_nan=False,
        )
    )
