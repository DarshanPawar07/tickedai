import test from "node:test";
import assert from "node:assert/strict";
import {
  clampBoundingBox,
  normalizeBoundingBox,
  denormalizeBoundingBox,
} from "../../src/document/coordinate-utils";

test("landscape coordinates round-trip", () => {
  const box = { x: 30, y: 20, width: 50, height: 60 };
  assert.deepEqual(
    denormalizeBoundingBox(normalizeBoundingBox(box, 400, 200), 400, 200),
    box,
  );
  assert.throws(() => normalizeBoundingBox(box, 0, 100));
});
test("clip a partly off-page box without shifting the contents", () => {
  assert.deepEqual(
    clampBoundingBox({ x: -10, y: 95, width: 50, height: 20 }, 100, 100),
    { x: 0, y: 95, width: 40, height: 5 },
  );
});
