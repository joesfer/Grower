# Reference output from the C++ code

The files in `../fixtures` were recorded by running the C++ sources in commit 9ddb942, so that the tests can tell whether the TypeScript code still does the same. They don't need to be regenerated unless a test is added.

`prepare.py` takes the functions of each stage from the git history, and `harness.cpp` has just enough of the Maya types to compile them. A few changes allow a repeatable comparison:

- The random numbers come from the generator in `src/random.ts`, instead of `rand()`.
- `float` becomes `double`, which is what JavaScript uses, and pi has all its digits.
- The nearest neighbours come from an exhaustive search, sorted by distance. The original used the kd-tree of [RenderLib](https://github.com/joesfer/RenderLib), which returns them in no particular order, and can miss one when there are more than it was asked for. The number of nodes changes by about 0.1% with it.
- The thickness curve is a straight line from the root to the tips.

To record the files again, with `g++` and Python 3:

```sh
sh run.sh
```
