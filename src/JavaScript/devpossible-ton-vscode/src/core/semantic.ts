import { TonRange } from '@devpossible/ton';
import { Model, occurrences } from './model';

export const tokenTypes = ['class', 'property', 'enum', 'enumMember', 'type', 'function'] as const;
export const tokenModifiers = ['declaration'] as const;

export interface SemanticSpan extends TonRange {
  type: typeof tokenTypes[number];
  declaration: boolean;
}

export function semanticSpans(model: Model): SemanticSpan[] {
  const spans: SemanticSpan[] = occurrences(model).filter(item => !item.uri).map(item => ({
    start: item.start, end: item.end, declaration: !!item.declaration,
    type: item.kind === 'enumValue' ? 'enumMember' : item.kind
  }));
  const plain = (range: TonRange, type: SemanticSpan['type']) =>
    spans.push({ start: range.start, end: range.end, type, declaration: false });
  for (const schema of model.tree.schemas) {
    for (const line of schema.properties) {
      if (line.typeToken) plain(line.typeToken, 'type');
      line.constraints.forEach(constraint => plain(constraint.token, 'function'));
    }
  }
  return spans.sort((a, b) => a.start - b.start);
}
