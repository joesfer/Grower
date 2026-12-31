/*
 * The Sampler stage: scatters attractor points over the surface of a mesh.
 *
 * Every triangle is chosen with a probability proportional to its area, so the points are spread evenly. If the
 * vertices have a lightness, it scales that probability: black triangles get no points, and nothing grows there.
 */
import type { Mesh } from "./mesh.ts";

export interface Samples {
	/** x, y, z of each point */
	points: Float64Array;
	/** Surface normal at each point */
	normals: Float64Array;
}

/**
 * @param lightness 0 to 1 for each vertex, or null to ignore it
 * @param random    returns numbers from 0 to 1
 */
export function sampleMesh(mesh: Mesh, numSamples: number, lightness: ArrayLike<number> | null, random: () => number): Samples {
	const { positions, normals: vNormals, triangles } = mesh;
	const numTriangles = triangles.length / 3;

	// All the random numbers that choose a triangle come first, so painting the mesh moves as few points as possible
	const triangleRandom = new Float64Array(numSamples);
	for (let i = 0; i < numSamples; i++) triangleRandom[i] = random();

	// Cumulative distribution of the importance of the triangles. It isn't normalized.
	const cdf = new Float64Array(numTriangles);
	let total = 0;
	for (let t = 0; t < numTriangles; t++) {
		const iA = triangles[3 * t], iB = triangles[3 * t + 1], iC = triangles[3 * t + 2];
		const a = 3 * iA, b = 3 * iB, c = 3 * iC;
		const abX = positions[b] - positions[a], abY = positions[b + 1] - positions[a + 1], abZ = positions[b + 2] - positions[a + 2];
		const acX = positions[c] - positions[a], acY = positions[c + 1] - positions[a + 1], acZ = positions[c + 2] - positions[a + 2];
		const area = 0.5 * Math.sqrt((abY * acZ - abZ * acY) ** 2 + (abZ * acX - abX * acZ) ** 2 + (abX * acY - abY * acX) ** 2);
		const importance = lightness ? (lightness[iA] + lightness[iB] + lightness[iC]) / 3 : 1;
		total += area * Math.min(1, Math.max(0, importance));
		cdf[t] = total;
	}
	if (total === 0) return { points: new Float64Array(0), normals: new Float64Array(0) };

	const points = new Float64Array(3 * numSamples);
	const normals = new Float64Array(3 * numSamples);
	for (let i = 0; i < numSamples; i++) {
		const t = firstAtLeast(cdf, triangleRandom[i] * total);

		// Barycentric coordinates, discarding the ones outside of the triangle
		let u, v;
		do {
			u = random();
			v = random();
		} while (u + v > 1);
		const w = 1 - u - v;

		const a = 3 * triangles[3 * t], b = 3 * triangles[3 * t + 1], c = 3 * triangles[3 * t + 2];
		let squaredLength = 0;
		for (let k = 0; k < 3; k++) {
			points[3 * i + k] = positions[a + k] * w + positions[b + k] * u + positions[c + k] * v;
			normals[3 * i + k] = vNormals[a + k] * w + vNormals[b + k] * u + vNormals[c + k] * v;
			squaredLength += normals[3 * i + k] ** 2;
		}
		const length = Math.sqrt(squaredLength) || 1;
		for (let k = 0; k < 3; k++) normals[3 * i + k] /= length;
	}
	return { points, normals };
}

/** Index of the first element that isn't smaller than the value, in a sorted array. */
function firstAtLeast(sorted: Float64Array, value: number): number {
	let low = 0, high = sorted.length - 1;
	while (low < high) {
		const middle = (low + high) >> 1;
		if (sorted[middle] < value) low = middle + 1;
		else high = middle;
	}
	return low;
}
