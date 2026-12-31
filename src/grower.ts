/*
 * The Grower stage: grows a tree of nodes towards the attractor points with the Space Colonization Algorithm.
 *
 *   Adam Runions, Brendan Lane, Przemyslaw Prusinkiewicz. Modeling Trees with a Space Colonization Algorithm.
 *   Eurographics Workshop on Natural Phenomena, 2007. http://algorithmicbotany.org/papers/colonization.egwnp2007.html
 */
import { KdTree } from "./kdTree.ts";
import type { Samples } from "./sampler.ts";

export const NO_PARENT = -1;

export type Vector = [number, number, number];

export interface GrowerNode {
	pos: Vector;
	surfaceNormal: Vector;
	/** Index of the parent, which always comes before its children in the array */
	parent: number;
	children: number[];
	/** Set by the Trimmer stage: the branch ends before this node */
	trimmed: boolean;
}

/** The distances are fractions of the longest side of the bounding box of the attractors. */
export interface GrowerSettings {
	/** How far an attractor can influence a node. High values let the structure jump between distant areas. */
	searchRadius: number;
	/** Attractors this close to a node die. Large values give smoother branches, and small ones curlier shapes. */
	killRadius: number;
	/** Distance between a node and the next one */
	growDist: number;
	/** How many attractors can affect a node. Large values smooth the branches out, and small ones make them noisier. */
	maxNeighbors: number;
}

const distance = (a: Vector, b: ArrayLike<number>, offset = 0) =>
	Math.sqrt((a[0] - b[offset]) ** 2 + (a[1] - b[offset + 1]) ** 2 + (a[2] - b[offset + 2]) ** 2);

function normalize(v: Vector): void {
	const length = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
	if (length === 0) return;
	v[0] /= length;
	v[1] /= length;
	v[2] /= length;
}

/** Longest side of the bounding box of some points */
export function longestSide(points: Float64Array): number {
	let longest = 0;
	for (let k = 0; k < 3; k++) {
		let min = Infinity, max = -Infinity;
		for (let i = k; i < points.length; i += 3) {
			min = Math.min(min, points[i]);
			max = Math.max(max, points[i]);
		}
		longest = Math.max(longest, max - min);
	}
	return longest;
}

/** Grows from a single position until no more attractors can be reached. The first node is the root. */
export function grow(samples: Samples, sourcePos: Vector, settings: GrowerSettings): GrowerNode[] {
	const { points, normals } = samples;
	const count = points.length / 3;
	if (count === 0) return [];

	const scale = longestSide(points);
	const searchRadius = settings.searchRadius * scale;
	const killRadius = settings.killRadius * scale;
	const growDist = settings.growDist * scale;
	const { maxNeighbors } = settings;

	const knn = new KdTree(points);
	const neighbors = new Uint32Array(maxNeighbors);

	const createNode = (pos: Vector, parent: number): GrowerNode =>
		({ pos, surfaceNormal: [0, 0, 0], parent, children: [], trimmed: false });
	const nodes = [createNode([...sourcePos], NO_PARENT)];
	let aliveNodes = [0];

	const activeAttractors = new Uint8Array(count).fill(1);
	/** The node closest to each attractor so far, and how far it is */
	const closestNode = new Int32Array(count).fill(-1);
	const closestDistance = new Float64Array(count).fill(Infinity);

	/** Last iteration where each attractor was added to affectedPoints, to add it only once */
	const affectedAt = new Int32Array(count).fill(-1);

	for (let iteration = 0; aliveNodes.length > 0; iteration++) {
		// find the attractors close to each alive node, and which node is the closest to each of them
		const affectedPoints: number[] = [];
		for (const aliveNode of aliveNodes) {
			const { pos } = nodes[aliveNode];
			const found = knn.nearestNeighbors(pos[0], pos[1], pos[2], searchRadius, maxNeighbors, neighbors);
			for (let j = 0; j < found; j++) {
				const neighbor = neighbors[j];
				// Attractors that are already dead take up places in the list of neighbors too
				if (!activeAttractors[neighbor]) continue;

				if (affectedAt[neighbor] !== iteration) {
					affectedAt[neighbor] = iteration;
					affectedPoints.push(neighbor);
				}
				const dist = distance(pos, points, 3 * neighbor);
				if (dist < closestDistance[neighbor]) {
					closestNode[neighbor] = aliveNode;
					closestDistance[neighbor] = dist;
				}
			}
		}

		// The nodes which are the closest to some attractor are the candidates to spawn new nodes, and the only ones
		// that remain alive. Each one grows towards the average direction of its attractors.
		const growDirections = new Map<number, Vector>();
		for (const point of affectedPoints) {
			const node = closestNode[point];
			let growDirection = growDirections.get(node);
			if (!growDirection) growDirections.set(node, growDirection = [0, 0, 0]);
			const { pos } = nodes[node];
			const dir: Vector = [points[3 * point] - pos[0], points[3 * point + 1] - pos[1], points[3 * point + 2] - pos[2]];
			normalize(dir);
			for (let k = 0; k < 3; k++) growDirection[k] += dir[k];
		}
		aliveNodes = [...growDirections.keys()];

		// spawn new nodes
		const newNodes: number[] = [];
		for (let i = 0; i < aliveNodes.length; i++) {
			const nodeIdx = aliveNodes[i];
			const srcNode = nodes[nodeIdx];
			const growDirection = growDirections.get(nodeIdx)!;
			normalize(growDirection);
			const pos = srcNode.pos.map((x, k) => x + growDist * growDirection[k]) as Vector;

			if (srcNode.children.some((child) => distance(nodes[child].pos, pos) <= 0.0001)) {
				// this node is stuck in a loop, trying to produce the same children
				aliveNodes[i] = aliveNodes[aliveNodes.length - 1];
				aliveNodes.pop();
				i--;
			} else {
				srcNode.children.push(nodes.length);
				newNodes.push(nodes.length);
				nodes.push(createNode(pos, nodeIdx));
			}
		}
		for (const node of newNodes) aliveNodes.push(node);

		// use the new nodes to kill the attractors around them
		for (const node of newNodes) {
			const { pos } = nodes[node];
			const found = knn.nearestNeighbors(pos[0], pos[1], pos[2], killRadius, maxNeighbors, neighbors);
			for (let j = 0; j < found; j++) activeAttractors[neighbors[j]] = 0;
		}
	}

	setNormalsAndStraighten(nodes, normals, knn, killRadius);
	return nodes;
}

/** Gives each node the normal of the surface under it, and moves the branches that turn too sharply to the previous node. */
function setNormalsAndStraighten(nodes: GrowerNode[], normals: Float64Array, knn: KdTree, killRadius: number): void {
	const minCosAngle = Math.cos(Math.PI / 4); // 45 degrees
	const nearest = new Uint32Array(1);
	for (const node of nodes) {
		const parent = node.parent === NO_PARENT ? null : nodes[node.parent];

		if (knn.nearestNeighbors(node.pos[0], node.pos[1], node.pos[2], killRadius, 1, nearest) === 1) {
			node.surfaceNormal = [normals[3 * nearest[0]], normals[3 * nearest[0] + 1], normals[3 * nearest[0] + 2]];
		} else if (parent) {
			node.surfaceNormal = [...parent.surfaceNormal];
		} else {
			node.surfaceNormal = [0, 1, 0];
		}

		if (!parent) continue;
		const direction = (from: GrowerNode, to: GrowerNode): Vector => {
			const v: Vector = [to.pos[0] - from.pos[0], to.pos[1] - from.pos[1], to.pos[2] - from.pos[2]];
			normalize(v);
			return v;
		};
		const fromParent = direction(parent, node);
		for (let j = 0; j < node.children.length; j++) {
			const child = node.children[j];
			const toChild = direction(node, nodes[child]);
			const cosAngle = fromParent[0] * toChild[0] + fromParent[1] * toChild[1] + fromParent[2] * toChild[2];
			if (cosAngle < minCosAngle) {
				nodes[child].parent = node.parent;
				parent.children.push(child);
				node.children[j] = node.children[node.children.length - 1];
				node.children.pop();
				j--;
			}
		}
	}
}
