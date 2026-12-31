import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { grow, type GrowerSettings } from "../src/grower.ts";
import { calculateThickness, createMesh } from "../src/growerShape.ts";
import { parseObj } from "../src/mesh.ts";
import { seededRandom } from "../src/random.ts";
import { sampleMesh } from "../src/sampler.ts";
import { getMaxDepth, trim } from "../src/trimmer.ts";

const bunny = parseObj(readFileSync(new URL("../docs/models/bunny.obj", import.meta.url), "utf8"));
const samples = sampleMesh(bunny, 2000, null, seededRandom(1));
const defaults: GrowerSettings = { searchRadius: 0.5, killRadius: 0.01, growDist: 0.01, maxNeighbors: 10 };
const start: [number, number, number] = [-0.3, 0.1, 0.1];

/** Fraction of the attractors that have a node nearby */
function coverage(settings: GrowerSettings): number {
	const nodes = grow(samples, start, settings);
	let covered = 0;
	for (let i = 0; i < samples.points.length; i += 3) {
		const [x, y, z] = samples.points.subarray(i, i + 3);
		if (nodes.some(({ pos }) => Math.hypot(pos[0] - x, pos[1] - y, pos[2] - z) < settings.killRadius + 0.03)) covered++;
	}
	return covered / (samples.points.length / 3);
}

test("covers the whole surface, whatever the kill radius and number of neighbors", () => {
	for (const changes of [{}, { killRadius: 0.05 }, { maxNeighbors: 1 }, { killRadius: 0.03, growDist: 0.02 }]) {
		assert.ok(coverage({ ...defaults, ...changes }) > 0.95, JSON.stringify(changes));
	}
});

test("makes rings of vertices with the thickness of their node", () => {
	const nodes = grow(samples, start, defaults);
	const thickness = calculateThickness(nodes);
	const { vertices } = createMesh(nodes, thickness, 0.05, 4);
	let v = 0;
	nodes.forEach((node, i) => {
		for (let ring = Math.max(1, node.children.length); ring > 0; ring--, v += 12) {
			const [ax, ay, az, , , , bx, by, bz] = vertices.subarray(v, v + 9);
			assert.ok(Math.abs(Math.hypot(ax - bx, ay - by, az - bz) - 2 * 0.05 * thickness[i]) < 1e-9);
		}
	});
});

test("cuts the branches at a depth", () => {
	const nodes = grow(samples, start, defaults);
	trim(nodes, 0.5);
	const { quads } = createMesh(nodes, calculateThickness(nodes), 0.05, 4);
	let kept = 0;
	const depths: number[] = [];
	for (const node of nodes) {
		const depth = node.parent < 0 ? 0 : depths[node.parent] + 1;
		depths.push(depth);
		if (depth > 0 && depth <= Math.ceil(getMaxDepth(nodes) / 2)) kept++;
	}
	assert.equal(quads.length, kept * 4 * 4);
});
