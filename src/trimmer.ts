/*
 * The Trimmer stage: cuts the branches at a given number of nodes from the root, which animates the growth.
 */
import type { GrowerNode } from "./grower.ts";

/** Calls visit for the nodes at each depth, starting with the root, until it returns false or there are no more. */
function forEachDepth(nodes: GrowerNode[], visit: (depth: number, active: number[]) => boolean): void {
	let active = nodes.length > 0 ? [0] : [];
	for (let depth = 0; active.length > 0 && visit(depth, active); depth++) {
		active = active.flatMap((node) => nodes[node].children);
	}
}

/** Number of nodes from the root to the furthest tip */
export function getMaxDepth(nodes: GrowerNode[]): number {
	let maxDepth = 0;
	forEachDepth(nodes, (depth) => {
		maxDepth = depth + 1;
		return true;
	});
	return maxDepth;
}

/** @param percentLength how much of the longest branch to keep, from 0 to 1 */
export function trim(nodes: GrowerNode[], percentLength: number): void {
	const maxLength = Math.ceil(getMaxDepth(nodes) * percentLength) + 1;
	forEachDepth(nodes, (depth, active) => {
		// The nodes further away can keep an old value, because the mesh stops at the first trimmed one
		for (const node of active) nodes[node].trimmed = depth === maxLength;
		return depth < maxLength;
	});
}
