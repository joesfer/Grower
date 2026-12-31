// Compares the results with the ones of the original C++ code. See reference/README.md
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { grow } from "../src/grower.ts";
import { calculateThickness, createMesh } from "../src/growerShape.ts";
import { parseObj } from "../src/mesh.ts";
import { seededRandom } from "../src/random.ts";
import { sampleMesh } from "../src/sampler.ts";
import { trim } from "../src/trimmer.ts";

const bunny = parseObj(readFileSync(new URL("../docs/models/bunny.obj", import.meta.url), "utf8"));

function compare(expected: string, actual: number[][]): void {
	const lines = expected.trim().split("\n").filter((line) => !/[a-z]/.test(line));
	assert.equal(actual.length, lines.length);
	lines.forEach((line, i) => {
		line.split(" ").forEach((word, j) => {
			assert.ok(Math.abs(Number(word) - actual[i][j]) < 2e-6, `line ${i}: ${actual[i]} instead of ${line}`);
		});
	});
}

function rows(values: ArrayLike<number>, size: number): number[][] {
	return Array.from({ length: values.length / size }, (_, i) => Array.from({ length: size }, (_, j) => values[size * i + j]));
}

/** The arguments are in the order of the ones in reference/run.sh */
function run(samples: number, searchRadius: number, killRadius: number, growDist: number, maxNeighbors: number,
	painted: boolean, length: number, tubeSections: number): number[][] {
	const lightness = painted ? rows(bunny.positions, 3).map(([x]) => (x > 0.1 ? 0 : 1)) : null;
	const points = sampleMesh(bunny, samples, lightness, seededRandom(1));
	const nodes = grow(points, [-0.3, 0.1, 0.1], { searchRadius, killRadius, growDist, maxNeighbors });
	trim(nodes, length);
	const { vertices, quads } = createMesh(nodes, calculateThickness(nodes), 0.05, tubeSections);
	return [...nodes.map((node) => [node.parent, ...node.pos]), ...rows(vertices, 3), ...rows(quads, 4)];
}

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");

test("grows the same branches as the original", () => {
	compare(fixture("whole.txt"), run(300, 0.5, 0.01, 0.01, 10, false, 1, 3));
});

test("grows the same branches as the original, on a painted mesh and with the branches cut", () => {
	compare(fixture("painted_and_trimmed.txt"), run(600, 0.2, 0.03, 0.02, 40, true, 0.6, 4));
});
