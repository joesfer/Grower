import assert from "node:assert/strict";
import { test } from "node:test";
import { KdTree } from "../src/kdTree.ts";
import { seededRandom } from "../src/random.ts";

test("finds the same neighbors as an exhaustive search", () => {
	const random = seededRandom(7);
	for (const count of [1, 2, 3, 10, 500]) {
		const points = Float64Array.from({ length: 3 * count }, random);
		const tree = new KdTree(points);
		for (const [radius, maxNeighbors] of [[0.1, 5], [0.3, 1], [0.5, 20], [2, 1000]]) {
			const [x, y, z] = [random(), random(), random()];
			const expected = Array.from({ length: count }, (_, i) => i)
				.map((i) => ({ i, d: Math.hypot(points[3 * i] - x, points[3 * i + 1] - y, points[3 * i + 2] - z) }))
				.filter(({ d }) => d < radius).sort((a, b) => a.d - b.d).slice(0, maxNeighbors).map(({ i }) => i);
			const result = new Uint32Array(maxNeighbors);
			const found = tree.nearestNeighbors(x, y, z, radius, maxNeighbors, result);
			assert.deepEqual([...result.subarray(0, found)], expected);
		}
	}
});
