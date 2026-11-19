const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const exportsObject = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/components/ui/Pagination/getPaginationRange.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, { exports: exportsObject });
const range = (...args) => Array.from(exportsObject.getPaginationRange(...args));

function verify(current, total, siblings = 1, boundaries = 2) {
  const items = range(current, total, siblings, boundaries);
  const numbers = items.filter(item => typeof item === 'number');
  const context = JSON.stringify({ current, total, siblings, boundaries, items });
  assert.equal(new Set(numbers).size, numbers.length, context);
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b), context);
  assert.ok(numbers.every(page => Number.isInteger(page) && page >= 1 && page <= total), context);
  assert.ok(numbers.includes(current), context);
  for (let page = 1; page <= Math.min(boundaries, total); page++) {
    assert.ok(numbers.includes(page), context);
    assert.ok(numbers.includes(total - page + 1), context);
  }
  for (let page = Math.max(1, current - siblings); page <= Math.min(total, current + siblings); page++) {
    assert.ok(numbers.includes(page), context);
  }
  items.forEach((item, index) => {
    if (item === 'dots') {
      assert.ok(index > 0 && index < items.length - 1, context);
      assert.equal(typeof items[index - 1], 'number', context);
      assert.equal(typeof items[index + 1], 'number', context);
      assert.ok(items[index + 1] - items[index - 1] > 2, context);
    } else if (index > 0 && typeof items[index - 1] === 'number') {
      assert.equal(item - items[index - 1], 1, context);
    }
  });
  return items;
}

test('zero, one and two pages return only existing page numbers', () => {
  assert.deepEqual(range(1, 0), []);
  assert.deepEqual(range(1, 1), [1]);
  assert.deepEqual(range(1, 2), [1, 2]);
  assert.deepEqual(range(2, 2), [1, 2]);
});

for (const total of [3, 5, 6, 7, 8, 12, 20, 100]) {
  test('representative positions and invariants for total=' + total, () => {
    for (const current of new Set([1, 2, 3, Math.ceil(total / 2), total - 2, total - 1, total])) {
      const items = verify(current, total);
      if (total <= 9) assert.deepEqual(items, Array.from({ length: total }, (_, i) => i + 1));
    }
  });
}

test('5/12 fills the single missing page instead of silently skipping 3', () => {
  assert.deepEqual(range(5, 12), [1, 2, 3, 4, 5, 6, 'dots', 11, 12]);
});

test('the symmetric right-side gap includes the single missing page', () => {
  assert.deepEqual(range(8, 12), [1, 2, 'dots', 7, 8, 9, 10, 11, 12]);
});

test('existing edge and two-dots ranges retain their visible pages', () => {
  assert.deepEqual(range(1, 12), [1, 2, 'dots', 11, 12]);
  assert.deepEqual(range(12, 12), [1, 2, 'dots', 11, 12]);
  assert.deepEqual(range(10, 20), [1, 2, 'dots', 9, 10, 11, 'dots', 19, 20]);
});

test('all 5,050 valid default ranges satisfy the invariants', () => {
  let checked = 0;
  for (let total = 1; total <= 100; total++) {
    for (let current = 1; current <= total; current++) { verify(current, total); checked++; }
  }
  assert.equal(checked, 5050);
});

test('60,600 ranges also preserve configurable sibling and boundary counts', () => {
  let checked = 0;
  for (const siblings of [0, 1, 2, 3]) {
    for (const boundaries of [1, 2, 3]) {
      for (let total = 1; total <= 100; total++) {
        for (let current = 1; current <= total; current++) {
          verify(current, total, siblings, boundaries); checked++;
        }
      }
    }
  }
  assert.equal(checked, 60600);
});

test('sampled invalid inputs retain legacy behavior without new sanitization', () => {
  for (const current of [0, -2, 13]) assert.deepEqual(range(current, 12), [1, 2, 'dots', 11, 12]);
  assert.deepEqual(range(2.5, 12), [1, 2, 3, 'dots', 11, 12]);
  assert.deepEqual(range(NaN, 12), [1, 2, 11, 12]);
  assert.deepEqual(range(1, -1), []);
  assert.deepEqual(range(1, 2.5), [1, 2]);
  assert.deepEqual(range(0, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(range(9, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(range(1, Infinity), [1, 2, 'dots', Infinity, Infinity]);
});
