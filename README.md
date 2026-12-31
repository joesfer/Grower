# Grower

Grows veins, roots and other branching structures over the surface of a 3D model. It runs in the browser: **[live demo](https://joesfer.github.io/Grower/)**.

It implements the [Space Colonization Algorithm](http://algorithmicbotany.org/papers/colonization.egwnp2007.html) by Runions, Lane and Prusinkiewicz: the surface is covered with attractor points, and the branches grow towards the ones nearby, which disappear when they are reached. Painting the model decides where it can grow.

## Running it

The page in `docs/` is plain HTML, JavaScript modules and WebGL 2, with no dependencies. The compiled JavaScript is committed, so it works without building anything:

```sh
npm start        # serves docs/ on http://localhost:8000 (any web server will do)
```

GitHub Pages publishes `docs/` from the `master` branch. To change the code, edit `src/`, then build and commit both. You need Node 22.18 or later. TypeScript is the only build tool.

```sh
npm install
npm test         # checks the results against the recorded ones in test/fixtures/
npm run build    # compiles src/ into docs/js/
```

## Where things are

The structure goes through four stages, one after the other:

| File in `src/` | |
|---|---|
| `sampler.ts` | Scatters the attractor points over the surface |
| `grower.ts` | Grows a tree of nodes towards them |
| `trimmer.ts` | Cuts the branches at a given length, to animate the growth |
| `growerShape.ts` | Wraps the branches in tubes that get thinner towards the tips |

They don't depend on the browser. The rest of the files are:

| File in `src/` | |
|---|---|
| `kdTree.ts` | Search for the nearest attractors |
| `mesh.ts`, `random.ts` | OBJ files, and random numbers with a seed |
| `app.ts`, `worker.ts`, `messages.ts` | User interface, background thread, and the messages between them |
| `renderer.ts`, `camera.ts` | Drawing with WebGL 2 |

## Embedding the page

These URL parameters choose what the page opens with:

- `?model=bunny` or `?model=spot`
- `?paint=half`, to block the upper half of the model
- `?surface=1` and `?attractors=1`, to show them
- `?length=0.5`, from 0 to 1, to show a still structure instead of the animation
- `?samples=5000`, and also `searchRadius`, `killRadius`, `growDist`, `maxNeighbors`, `thickness` and `tubeSections`

"Save OBJ" downloads a file, which a sandboxed iframe blocks unless its `sandbox` attribute includes `allow-downloads`:

```html
<iframe src="https://joesfer.github.io/Grower/?model=bunny" width="100%" height="760"
	sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"></iframe>
```

## License

[MIT](LICENSE.txt). Copyright (c) 2012, Jose Esteve.

The models in `docs/models/` have their own terms:

- `bunny.obj` is the Stanford Bunny, simplified, from the [Stanford 3D Scanning Repository](https://graphics.stanford.edu/data/3Dscanrep/). It is free to use for research and to redistribute, with credit to the Stanford Computer Graphics Laboratory, but not for commercial purposes without their permission.
- `spot.obj` is [Spot](https://www.cs.cmu.edu/~kmcrane/Projects/ModelRepository/), by Keenan Crane, in the public domain (CC0).
