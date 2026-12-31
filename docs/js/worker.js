import { grow } from "./grower.js";
import { seededRandom } from "./random.js";
import { sampleMesh } from "./sampler.js";
self.onmessage = ({ data }) => {
    const startTime = performance.now();
    // Always the same random numbers, so a small change of the settings makes a small change in the result
    const samples = sampleMesh(data.mesh, data.numSamples, data.lightness, seededRandom(1));
    const nodes = grow(samples, data.start, data.settings);
    const response = { attractors: samples.points, nodes, milliseconds: performance.now() - startTime };
    self.postMessage(response);
};
