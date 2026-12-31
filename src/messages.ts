/* Messages between the page and the worker that grows the structure in the background. */
import type { GrowerNode, GrowerSettings, Vector } from "./grower.ts";
import type { Mesh } from "./mesh.ts";

export interface Request {
	mesh: Mesh;
	/** 0 to 1 for each vertex of the mesh: how much can grow there */
	lightness: Float32Array;
	numSamples: number;
	start: Vector;
	settings: GrowerSettings;
}

export interface Response {
	/** x, y, z of each attractor */
	attractors: Float64Array;
	nodes: GrowerNode[];
	milliseconds: number;
}
