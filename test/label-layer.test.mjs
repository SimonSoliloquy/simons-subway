import test from 'node:test';
import assert from 'node:assert/strict';
import { pack } from '../src/label-layer.js';

test('names packed into the texture never overlap or leave it', () => {
  const boxes = Array.from({ length: 300 }, (_, i) => ({ w: 20 + (i * 37) % 200, h: 12 + (i * 13) % 50 }));
  const { at, height } = pack(boxes, 512);
  at.forEach(([x, y], i) => {
    assert.ok(x >= 0 && x + boxes[i].w <= 512 && y >= 0 && y + boxes[i].h <= height);
    for (let j = 0; j < i; j++) {
      const [X, Y] = at[j];
      assert.ok(x >= X + boxes[j].w || X >= x + boxes[i].w || y >= Y + boxes[j].h || Y >= y + boxes[i].h, `${i} on ${j}`);
    }
  });
});
