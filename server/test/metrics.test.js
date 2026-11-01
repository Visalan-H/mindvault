import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recallAtK, reciprocalRank, mean } from '../../eval/metrics.js';
import { validateQueries, QueriesFileError } from '../../eval/queries.js';

test('recallAtK counts relevant ids within the top k', () => {
  const ranked = [9, 1, 8, 2, 7, 6, 3];
  assert.equal(recallAtK(ranked, [1, 2, 3], 5), 2 / 3);
  assert.equal(recallAtK(ranked, [1, 2, 3], 10), 1);
  assert.equal(recallAtK(ranked, [1, 2, 3], 1), 0);
  assert.equal(recallAtK([], [1], 5), 0);
});

test('reciprocalRank uses the first relevant hit, 0 when absent', () => {
  assert.equal(reciprocalRank([9, 8, 2, 1], [1, 2]), 1 / 3);
  assert.equal(reciprocalRank([1, 2], [1]), 1);
  assert.equal(reciprocalRank([9, 8], [1]), 0);
});

test('mean averages and handles empty input', () => {
  assert.equal(mean([1, 0.5, 0]), 0.5);
  assert.equal(mean([]), 0);
});

test('validateQueries accepts good input and rejects bad input clearly', () => {
  assert.ok(validateQueries([{ id: 'a', query: 'x', relevant: [1] }]));
  assert.throws(() => validateQueries({}), QueriesFileError);
  assert.throws(() => validateQueries([]), /empty/);
  assert.throws(() => validateQueries([{ id: 'a', query: '', relevant: [1] }]), /query/);
  assert.throws(() => validateQueries([{ id: 'a', query: 'x', relevant: ['1'] }]), /positive integer/);
  assert.throws(
    () => validateQueries([{ id: 'a', query: 'x', relevant: [1] }, { id: 'a', query: 'y', relevant: [2] }]),
    /repeats/,
  );
});
