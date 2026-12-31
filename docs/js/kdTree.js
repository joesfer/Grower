/*
 * A kd-tree to find the points nearest to a position.
 *
 * The tree is an ordering of the points: the root is the middle element of `order`, the points on one side of its
 * splitting plane are the elements before it, and the rest are the elements after it. Each half is a tree too.
 */
export class KdTree {
    points;
    order;
    /** Splitting axis of the node at each place of `order` */
    axis;
    /** Squared distances to the neighbors found so far, from nearest to furthest */
    distances = new Float64Array(0);
    /** @param points x, y, z of each point */
    constructor(points) {
        const count = points.length / 3;
        this.points = points;
        this.order = Uint32Array.from({ length: count }, (_, i) => i);
        this.axis = new Uint8Array(count);
        this.build(0, count);
    }
    build(begin, end) {
        if (end - begin < 2)
            return;
        const { points, order } = this;
        // Split across the axis where the points are most spread
        let axis = 0, largestExtent = -1;
        for (let k = 0; k < 3; k++) {
            let min = Infinity, max = -Infinity;
            for (let i = begin; i < end; i++) {
                const x = points[3 * order[i] + k];
                if (x < min)
                    min = x;
                if (x > max)
                    max = x;
            }
            if (max - min > largestExtent) {
                largestExtent = max - min;
                axis = k;
            }
        }
        order.subarray(begin, end).sort((a, b) => points[3 * a + axis] - points[3 * b + axis]);
        const middle = (begin + end) >> 1;
        this.axis[middle] = axis;
        this.build(begin, middle);
        this.build(middle + 1, end);
    }
    /**
     * Finds up to maxNeighbors points closer than the radius, and writes their indices to result, nearest first.
     * Returns how many there are. The points where active is 0 don't count.
     */
    nearestNeighbors(x, y, z, radius, maxNeighbors, result, active) {
        if (this.distances.length < maxNeighbors)
            this.distances = new Float64Array(maxNeighbors);
        const { points, order, axis, distances } = this;
        const position = [x, y, z];
        let found = 0;
        let limit = radius * radius; // squared distance a point has to improve on
        const search = (begin, end) => {
            if (begin >= end)
                return;
            const middle = (begin + end) >> 1;
            const point = order[middle];
            const p = 3 * point;
            const toPlane = position[axis[middle]] - points[p + axis[middle]];
            if (toPlane <= 0)
                search(begin, middle);
            else
                search(middle + 1, end);
            const squaredDistance = (points[p] - x) ** 2 + (points[p + 1] - y) ** 2 + (points[p + 2] - z) ** 2;
            if (squaredDistance < limit && (!active || active[point])) {
                // insert it in order, dropping the furthest one if the list is full
                let i = found < maxNeighbors ? found++ : maxNeighbors - 1;
                for (; i > 0 && distances[i - 1] > squaredDistance; i--) {
                    distances[i] = distances[i - 1];
                    result[i] = result[i - 1];
                }
                distances[i] = squaredDistance;
                result[i] = point;
                if (found === maxNeighbors)
                    limit = distances[maxNeighbors - 1];
            }
            if (toPlane * toPlane < limit) {
                if (toPlane <= 0)
                    search(middle + 1, end);
                else
                    search(begin, middle);
            }
        };
        search(0, order.length);
        return found;
    }
}
