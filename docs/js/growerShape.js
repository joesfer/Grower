/*
 * The GrowerShape stage: wraps the tree of nodes in tubes that get thinner towards the tips.
 */
import { NO_PARENT } from "./grower.js";
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Unit vector from a node to another one */
function direction(from, to) {
    const x = to.pos[0] - from.pos[0], y = to.pos[1] - from.pos[1], z = to.pos[2] - from.pos[2];
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    return [x / length, y / length, z / length];
}
/** Whether each node is part of the tree that is left after trimming it. */
function findActive(nodes) {
    const active = [];
    for (const node of nodes)
        active.push(!node.trimmed && (node.parent === NO_PARENT || active[node.parent]));
    return active;
}
/**
 * Thickness of the branches at each node, from 0 to 1. The section of a branch is the sum of the sections of its
 * children (Leonardo da Vinci's rule for trees), and all the tips have the same.
 */
export function calculateThickness(nodes) {
    const active = findActive(nodes);
    const thickness = new Float64Array(nodes.length);
    // Children always come after their parents
    for (let i = nodes.length - 1; i >= 0; i--) {
        // The first trimmed node counts as a tip, and what comes after it doesn't count
        if (!active[i] && !(nodes[i].trimmed && active[nodes[i].parent]))
            continue;
        let sqRadius = 0;
        if (!nodes[i].trimmed) {
            for (const child of nodes[i].children)
                sqRadius += thickness[child] ** 2;
        }
        thickness[i] = sqRadius > 0 ? Math.sqrt(sqRadius) : 1;
    }
    // The tips end in a spike
    for (let i = 0; i < nodes.length; i++) {
        const { children } = nodes[i];
        if (active[i] && (children.length === 0 || (children.length === 1 && nodes[children[0]].trimmed)))
            thickness[i] = 0.0001;
    }
    let min = Infinity, max = 0;
    for (const t of thickness) {
        min = Math.min(min, t);
        max = Math.max(max, t);
    }
    return thickness.map((t) => (t - min) / Math.max(1e-8, max - min));
}
/**
 * @param radius       radius of the thickest branch
 * @param tubeSections number of sides of the tubes
 */
export function createMesh(nodes, thickness, radius, tubeSections) {
    const active = findActive(nodes);
    // A node has a ring of vertices for each child, or a single one if it is a tip
    const vertexOffsets = new Int32Array(nodes.length);
    let ringCount = 0, activeNodes = 0;
    for (let i = 0; i < nodes.length; i++) {
        if (!active[i])
            continue;
        vertexOffsets[i] = ringCount * tubeSections;
        ringCount += Math.max(1, nodes[i].children.length);
        activeNodes++;
    }
    const vertices = new Float64Array(3 * ringCount * tubeSections);
    let v = 0;
    for (let i = 0; i < nodes.length; i++) {
        if (!active[i])
            continue;
        const node = nodes[i];
        // The ring faces the thickest child. If they are all tips without any thickness, it shrinks to a point.
        let axis = [1, 0, 0];
        if (node.children.length > 0) {
            axis = [0, 0, 0];
            let largestThickness = 0;
            for (const child of node.children) {
                if (thickness[child] > largestThickness) {
                    largestThickness = thickness[child];
                    axis = direction(node, nodes[child]);
                }
            }
        }
        else if (node.parent !== NO_PARENT) {
            axis = direction(nodes[node.parent], node);
        }
        let ox = cross(axis, node.surfaceNormal);
        let length = Math.hypot(...ox);
        if (length < 1e-6) {
            // the branch goes straight out of the surface, so any other direction will do
            ox = cross(axis, Math.abs(axis[0]) < 0.5 ? [1, 0, 0] : [0, 1, 0]);
            length = Math.hypot(...ox) || 1;
        }
        ox = [ox[0] / length, ox[1] / length, ox[2] / length];
        const oy = cross(axis, ox);
        // The tube rests on the surface, instead of being cut by it
        const thick = thickness[i] * radius;
        const center = node.pos.map((x, k) => x + node.surfaceNormal[k] * thick);
        for (let ring = Math.max(1, node.children.length); ring > 0; ring--) {
            for (let j = 0; j < tubeSections; j++) {
                const angle = (2 * Math.PI * j) / tubeSections;
                const x = thick * Math.cos(angle), y = thick * Math.sin(angle);
                for (let k = 0; k < 3; k++)
                    vertices[v++] = center[k] + x * ox[k] + y * oy[k];
            }
        }
    }
    // Join each node to the ring that its parent has for it
    const quads = new Uint32Array(4 * tubeSections * Math.max(0, activeNodes - 1));
    let q = 0;
    for (let i = 1; i < nodes.length; i++) {
        if (!active[i])
            continue;
        const { parent } = nodes[i];
        const a = vertexOffsets[parent] + tubeSections * nodes[parent].children.indexOf(i);
        const b = vertexOffsets[i];
        for (let j = 0; j < tubeSections; j++) {
            const next = (j + 1) % tubeSections;
            quads[q++] = a + j;
            quads[q++] = a + next;
            quads[q++] = b + next;
            quads[q++] = b + j;
        }
    }
    return { vertices, quads };
}
