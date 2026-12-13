import { createInterface } from 'node:readline';
import { TonParseError, TonParser, TonSerializer, TonValidator } from '../../src/JavaScript/devpossible-ton/dist/index.esm.js';

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { source, edit } = JSON.parse(line);
  let document;
  try {
    document = new TonParser({ strictDuplicateKeys: true }).parse(source);
  } catch (error) {
    if (!(error instanceof TonParseError)) throw error;
    console.log(JSON.stringify({ error: error.message }));
    continue;
  }
  if (edit !== undefined) document.rootObject.set('id', edit);
  console.log(JSON.stringify({
    data: document.toJSON(),
    valid: new TonValidator().validate(document).valid,
    text: new TonSerializer().serialize(document)
  }));
}
