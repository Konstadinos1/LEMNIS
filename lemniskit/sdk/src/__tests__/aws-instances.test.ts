import { describe, expect, it } from 'vitest';
import { closestInstances, findAwsInstance } from '../index.js';

describe('suggesting an AWS server LEMNIS has a price for', () => {
  it.each(['m5d.large', 'C5N.xlarge', ' t3.medim '])('suggests up to four real servers for %j', (typed) => {
    const close = closestInstances(typed);
    expect(close.length).toBeGreaterThan(0);
    expect(close.length).toBeLessThanOrEqual(4);
    for (const id of close) expect(findAwsInstance(id), id).toBeDefined();
  });

  it('puts the same size of the same generation first', () => {
    expect(closestInstances('m5d.large')[0]).toBe('m5.large');
  });

  it.each(['', '   ', '.', 'zz9.large', 'nonsense'])('suggests nothing for %j', (typed) => {
    expect(closestInstances(typed)).toEqual([]);
  });
});
