# PoreLab

Seven 3D simulations of how fluids move through porous materials like sand, rock and foam.

**[Open it in your browser](https://jeffers97.github.io/porelab/)**

| Simulation | What you can see |
| --- | --- |
| Pore Space | Pack grains in a box and measure how much space is left between them |
| Wettability | Change a drop's contact angle and see the forces at its edge |
| Capillary Rise | Water climbs a thin tube, and mercury is pushed down |
| Drainage & Imbibition | Push one fluid out with another, then reverse it and see what stays trapped |
| Percolation | Fill a grid at random until a path suddenly connects both sides |
| Darcy Flow | How pressure, viscosity and grain size set the flow |
| Gyroid & Foam | Design a pore structure, or match the porosity to two densities |

You can export any scene as STL, OBJ or GLB. For 3D printing, use **Gyroid & Foam**: its surfaces are closed. The others are mostly for looking at, with separate or overlapping pieces.

## Where the physics comes from

The topics follow the lecture series [*Flow in Porous Media*](https://www.youtube.com/watch?v=_0lNyVH7YyQ&list=PLToVM2r6qs2uncku0GPHLm2c4yA_u-xVf) by Prof. Martin Blunt of Imperial College London. This project isn't affiliated with him or the college.

The numbers use standard formulas: Young's equation, Young–Laplace pressure, Kozeny–Carman permeability and Darcy's law. The tests run the real simulations and check them, for example that halving a tube doubles the rise, and that a gyroid's surface area matches the known value.

Some parts are simplified:

- Drops ignore gravity, so large ones look rounder than they would be.
- Darcy tracers show speed on a log scale. They steer around grains, but they aren't a solved flow field.
- The pore network is a small grid with made-up pore sizes, so its pressures are examples, not data for a real rock.

## The code

Three.js and plain JavaScript.

- `src/modules/` has one file for each simulation
- `src/common.js` packs grains and measures porosity
- `src/main.js` handles the scene, controls, chart and export

```bash
npm install
npm run dev
npm test
```
