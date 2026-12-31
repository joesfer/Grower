/*
 * The user interface.
 *
 * The page can be opened in a given state through its URL, for instance to embed it in an article:
 *   ?model=spot           bunny (default) or spot
 *   ?paint=half           start with half of the model blocked
 *   ?surface=1            show the surface of the model
 *   ?attractors=1         show the attractors
 *   ?samples=5000         and also searchRadius, killRadius, growDist, maxNeighbors, thickness, tubeSections
 *   ?length=0.5           how much of the structure to show, without the animation
 */
import { Camera, intersect } from "./camera.js";
import { calculateThickness, createMesh } from "./growerShape.js";
import { parseObj, quadsToObj, vertexNormals } from "./mesh.js";
import { Renderer } from "./renderer.js";
import { trim } from "./trimmer.js";
const GROWTH_SECONDS = 6;
const BRUSH_RADIUS = 0.06; // fraction of the size of the model
const element = (id) => document.getElementById(id);
const canvas = element("view");
const statusLine = element("status");
const modelList = element("model");
const modelFile = element("modelFile");
const tools = element("tools");
const playButton = element("play");
const lengthSlider = element("length");
const showSurface = element("showSurface");
const showAttractors = element("showAttractors");
const settingsForm = element("settings");
const sliders = [...settingsForm.querySelectorAll("input")];
const parameters = new URLSearchParams(location.search);
/** Where the growth starts, relative to the bounding box of the model, and the direction to look from */
const views = {
    bunny: { start: [0.2, 0.05, 0.75], yaw: 0 },
    spot: { start: [0.5, 0.45, 0.02], yaw: 0.9 },
};
const camera = new Camera();
let renderer;
let mesh;
let lightness;
let start;
let size = 1; // longest side of the model
let nodes = [];
let tubes;
// ---------------------------------------------------------------- Drawing
let frameRequested = false;
let tubesChanged = false;
/** Time when the growth animation started, or null if it isn't playing */
let growthStart = null;
function requestDraw() {
    if (frameRequested)
        return;
    frameRequested = true;
    requestAnimationFrame(draw);
}
function draw(time) {
    frameRequested = false;
    if (growthStart !== null) {
        const progress = Math.max(0, (time - growthStart) / (1000 * GROWTH_SECONDS));
        lengthSlider.valueAsNumber = Math.min(1, progress);
        tubesChanged = true;
        if (progress >= 1)
            stopGrowth();
        else
            requestDraw();
    }
    if (tubesChanged)
        updateTubes();
    const scale = Math.min(2, devicePixelRatio);
    const width = Math.round(canvas.clientWidth * scale), height = Math.round(canvas.clientHeight * scale);
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    renderer.render({
        camera, showSurface: showSurface.checked, showAttractors: showAttractors.checked,
        showStart: showAttractors.checked || selectedTool() === "start",
    });
}
function updateTubes() {
    tubesChanged = false;
    trim(nodes, lengthSlider.valueAsNumber);
    tubes = createMesh(nodes, calculateThickness(nodes), setting("thickness") * size, setting("tubeSections"));
    const triangles = new Uint32Array((tubes.quads.length / 4) * 6);
    for (let q = 0, t = 0; q < tubes.quads.length; q += 4) {
        for (const corner of [0, 1, 2, 0, 2, 3])
            triangles[t++] = tubes.quads[q + corner];
    }
    renderer.tubes.set(tubes.vertices, vertexNormals(tubes.vertices, triangles), null, triangles);
}
function redrawTubes() {
    tubesChanged = true;
    requestDraw();
}
function startGrowth() {
    growthStart = performance.now();
    playButton.textContent = "Stop";
    requestDraw();
}
function stopGrowth() {
    growthStart = null;
    playButton.textContent = "Grow";
}
// ---------------------------------------------------------------- Growing
const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
let working = false;
let changedWhileWorking = false;
let animateNextResult = false;
/** Grows the structure again in the background. If it is busy, it starts again when it finishes. */
function regrow() {
    if (working) {
        changedWhileWorking = true;
        return;
    }
    working = true;
    const request = {
        mesh, lightness, start, numSamples: setting("samples"),
        settings: {
            searchRadius: setting("searchRadius"), killRadius: setting("killRadius"),
            growDist: setting("growDist"), maxNeighbors: setting("maxNeighbors"),
        },
    };
    statusLine.textContent = "Growing…";
    worker.postMessage(request);
}
worker.onmessage = ({ data }) => {
    working = false;
    nodes = data.nodes;
    renderer.attractors.set(data.attractors, null, null, null);
    const count = (n) => n.toLocaleString("en");
    statusLine.textContent = data.attractors.length === 0
        ? "All of the surface is blocked"
        : `${count(nodes.length)} nodes from ${count(data.attractors.length / 3)} attractors in ${Math.round(data.milliseconds)} ms`;
    redrawTubes();
    if (changedWhileWorking) {
        changedWhileWorking = false;
        regrow();
    }
    else if (animateNextResult) {
        animateNextResult = false;
        startGrowth();
    }
};
worker.onerror = (event) => {
    working = false;
    statusLine.textContent = event.message || "Could not start the worker";
};
// ---------------------------------------------------------------- Model
function setModel(newMesh, view) {
    mesh = newMesh;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    mesh.positions.forEach((x, i) => {
        min[i % 3] = Math.min(min[i % 3], x);
        max[i % 3] = Math.max(max[i % 3], x);
    });
    const sides = max.map((x, k) => x - min[k]);
    size = Math.max(...sides);
    const center = min.map((x, k) => x + sides[k] / 2);
    const radius = Math.hypot(...sides) / 2;
    // By default, start right next to the model
    const relativeStart = view ? view.start : [-0.05, 0.5, 0.5];
    setStart(min.map((x, k) => x + relativeStart[k] * sides[k]));
    camera.target = center;
    camera.distance = 3.1 * radius;
    camera.yaw = view ? view.yaw : 0;
    camera.pitch = 0.15;
    renderer.setBounds(center, radius, min[1]);
    lightness = new Float32Array(mesh.positions.length / 3).fill(1);
    if (parameters.get("paint") === "half") {
        lightness.forEach((_, i) => { if (mesh.positions[3 * i + 1] > center[1] - 0.08 * sides[1])
            lightness[i] = 0; });
    }
    updateSurface();
    animateNextResult = !parameters.has("length");
    if (animateNextResult)
        lengthSlider.valueAsNumber = 0;
    regrow();
}
function setStart(position) {
    start = position;
    renderer.start.set(start, null, null, null);
}
function updateSurface() {
    renderer.surface.set(mesh.positions, mesh.normals, lightness, mesh.triangles);
}
async function loadModel(name) {
    const response = await fetch(`models/${name}.obj`);
    if (!response.ok)
        throw new Error(`Could not load the model: ${response.status}`);
    setModel(parseObj(await response.text()), views[name]);
}
const showError = (error) => { statusLine.textContent = error instanceof Error ? error.message : String(error); };
let currentModel = "bunny";
modelList.onchange = () => {
    if (modelList.value === "open") {
        modelList.value = currentModel;
        modelFile.click();
    }
    else {
        currentModel = modelList.value;
        loadModel(currentModel).catch(showError);
    }
};
modelFile.onchange = async () => {
    const file = modelFile.files?.[0];
    modelFile.value = "";
    if (!file)
        return;
    try {
        setModel(parseObj(await file.text()), null);
    }
    catch (error) {
        showError(error);
        return;
    }
    let option = modelList.querySelector("option[value=file]");
    if (!option) {
        option = new Option("", "file");
        option.disabled = true; // it can't be loaded again without opening it
        modelList.prepend(option);
    }
    option.textContent = file.name;
    modelList.value = currentModel = "file";
};
// ---------------------------------------------------------------- Mouse, touch and keyboard
const selectedTool = () => new FormData(tools).get("tool");
const pointers = new Map();
/** Point of the model under the pointer */
function pick(event) {
    const box = canvas.getBoundingClientRect();
    const x = (2 * (event.clientX - box.left)) / box.width - 1;
    const y = 1 - (2 * (event.clientY - box.top)) / box.height;
    return intersect(mesh, camera.eye(), camera.ray(x, y, box.width / box.height));
}
function useTool(event) {
    const tool = selectedTool();
    const point = pick(event);
    if (!point)
        return;
    if (tool === "start") {
        setStart(point);
    }
    else {
        const value = tool === "block" ? 0 : 1;
        const { positions } = mesh;
        for (let i = 0; i < lightness.length; i++) {
            const distance = Math.hypot(positions[3 * i] - point[0], positions[3 * i + 1] - point[1], positions[3 * i + 2] - point[2]);
            if (distance < BRUSH_RADIUS * size)
                lightness[i] = value;
        }
        updateSurface();
    }
    regrow();
    requestDraw();
}
function rotate(yaw, pitch) {
    camera.yaw += yaw;
    camera.pitch = Math.min(1.5, Math.max(-1.5, camera.pitch + pitch));
    requestDraw();
}
function zoom(factor) {
    camera.distance = Math.min(20 * size, Math.max(0.5 * size, camera.distance * factor));
    requestDraw();
}
canvas.onpointerdown = (event) => {
    if (!mesh)
        return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (selectedTool() === "rotate" || pointers.size > 1)
        return;
    stopGrowth();
    lengthSlider.valueAsNumber = 1;
    useTool(event);
};
canvas.onpointermove = (event) => {
    const last = pointers.get(event.pointerId);
    if (!last)
        return;
    if (pointers.size === 2) {
        // pinch
        const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        const after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
        if (before > 0 && after > 0)
            zoom(before / after);
    }
    else if (selectedTool() === "rotate") {
        rotate((last.x - event.clientX) * 0.01, (event.clientY - last.y) * 0.01);
    }
    else {
        useTool(event);
    }
    last.x = event.clientX;
    last.y = event.clientY;
};
canvas.onpointerup = canvas.onpointercancel = (event) => pointers.delete(event.pointerId);
canvas.addEventListener("wheel", (event) => {
    // Without a click first, the wheel scrolls the article around the page
    if (document.activeElement !== canvas)
        return;
    event.preventDefault();
    zoom(Math.exp(event.deltaY * 0.001));
}, { passive: false });
canvas.onkeydown = (event) => {
    const actions = {
        ArrowLeft: () => rotate(-0.1, 0), ArrowRight: () => rotate(0.1, 0),
        ArrowUp: () => rotate(0, 0.1), ArrowDown: () => rotate(0, -0.1),
        "+": () => zoom(0.9), "=": () => zoom(0.9), "-": () => zoom(1 / 0.9),
    };
    if (!actions[event.key])
        return;
    event.preventDefault();
    actions[event.key]();
};
tools.onsubmit = settingsForm.onsubmit = element("playback").onsubmit = (event) => event.preventDefault();
for (const radio of tools.querySelectorAll("input[name=tool]")) {
    radio.onchange = () => {
        canvas.classList.toggle("painting", selectedTool() !== "rotate");
        if (selectedTool() !== "rotate")
            showSurface.checked = true;
        requestDraw();
    };
}
element("clearPaint").onclick = () => {
    lightness.fill(1);
    updateSurface();
    regrow();
};
// ---------------------------------------------------------------- Settings
/** Value of a slider. The ones with a wide range hold its logarithm. */
function setting(id) {
    const slider = element(id);
    const value = slider.dataset.power ? Number(slider.dataset.power) ** slider.valueAsNumber : slider.valueAsNumber;
    return id === "samples" || id === "maxNeighbors" ? Math.round(value) : value;
}
function showValue(slider) {
    const value = setting(slider.id);
    slider.nextElementSibling.value = Number.isInteger(value) ? String(value) : value.toFixed(3);
}
for (const slider of sliders) {
    const parameter = Number(parameters.get(slider.id));
    if (parameter > 0)
        slider.value = slider.defaultValue = String(slider.dataset.power ? Math.log10(parameter) : parameter);
    showValue(slider);
    slider.oninput = () => {
        showValue(slider);
        if (slider.id === "thickness" || slider.id === "tubeSections")
            redrawTubes();
        else
            regrow();
    };
}
element("resetSettings").onclick = () => {
    settingsForm.reset();
    sliders.forEach(showValue);
    redrawTubes();
    regrow();
};
playButton.onclick = () => (growthStart === null ? startGrowth() : stopGrowth());
lengthSlider.oninput = () => {
    stopGrowth();
    redrawTubes();
};
showSurface.onchange = showAttractors.onchange = requestDraw;
element("save").onclick = () => {
    if (!tubes)
        return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([quadsToObj(tubes.vertices, tubes.quads)], { type: "model/obj" }));
    link.download = "grower.obj";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
// ---------------------------------------------------------------- Start
if (parameters.has("length"))
    lengthSlider.value = parameters.get("length");
showSurface.checked = parameters.get("surface") === "1";
showAttractors.checked = parameters.get("attractors") === "1";
const requestedModel = parameters.get("model");
if (requestedModel && requestedModel in views)
    modelList.value = currentModel = requestedModel;
try {
    renderer = new Renderer(canvas);
    new ResizeObserver(requestDraw).observe(canvas);
    loadModel(currentModel).catch(showError);
}
catch (error) {
    showError(error);
}
