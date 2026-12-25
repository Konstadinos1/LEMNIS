/** Small helpers for sentences people read. British list style: "AWS, Azure and Google Cloud". */
const AND = new Intl.ListFormat('en-GB', { type: 'conjunction' });
const OR = new Intl.ListFormat('en-GB', { type: 'disjunction' });

export const andList = (items: Iterable<string>): string => AND.format(items);
export const orList = (items: Iterable<string>): string => OR.format(items);

export function withArticle(noun: string): string {
  return `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;
}
