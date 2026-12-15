import { parse, stringify } from '@devpossible/ton';

export function tonToJson(text: string, indent: number | string = 2): string {
  return JSON.stringify(parse(text), null, indent) + '\n';
}

export function jsonToTon(json: string): string {
  return stringify(JSON.parse(json)).trimEnd() + '\n';
}
