# Mind map and Math lab

Both live under **Life** in the app (Mind map, Math lab).

## After an update

Everything happens online. Pushing to `main` builds the APK (the build installs the libraries and runs the checks itself, results are on the run page under "Checks").
The Mind map saves to your database, so its rules must be published once: the **Publish Firestore rules** workflow does it (one-time key setup in `ONLINE_SETUP.md`, "Publish rules automatically"), or paste `firestore.rules` into Firebase console, Firestore Database, Rules, Publish.
Without the rules the Mind map shows a "permission denied" hint. The Math lab needs nothing (it stores equations on the phone only).

---

## Mind map

A free canvas of boxes joined by arrows.

| Do this | What happens |
| --- | --- |
| Drag a box (hold with the mouse or finger) | Moves it. The position is saved when you let go. |
| Drag empty space | Pans the canvas. |
| Pinch, or mouse wheel | Zooms. |
| Double-tap empty space | Adds a new box there. |
| Double-tap a box (or press **Enter**) | Edit its text, note and colour. |
| Drag the small handle on a box onto another box | Joins them (arrow goes from the first to the second). |
| **Link to a child / parent** in the edit sheet | Joins to a box you pick next. |
| **Delete** key | Removes the selected box. |
| **Tab** | Adds a child to the selected box. |
| **Ctrl+Z / Ctrl+Y** | Undo / redo (last 60 steps). |

Rules (as in Thinkspace):

* One parent can have many children.
* One child can have two or more parents.
* There is **no level rule**. A "level 3" box can be the parent of a "level 2" box. Loops are allowed.
* Collapse a box to hide everything below it. A box stays visible if another visible parent still points to it.
* **Move with children** drags a box together with everything under it.
* **Tidy** lines the boxes up in layers when you want a clean layout.

### Compact look and corner sub-spaces

Nodes are small grey boxes with no heavy borders, joined by thin grey arrows on a plain beige canvas, so more ideas fit on one screen. The editor fills the space between the status bar and the tab bar; only the map inside moves (drag to pan, pinch to zoom).

Each node can also carry up to four small extra texts, one on each corner. This is optional and set per map:

1. When you tap **New map**, tick "Add small sub-spaces on the corners" and tick the corners you want (top left, top right, bottom left, bottom right). There are no preset names: what goes in a corner is up to you.
2. For an existing map, open it and tap the gear button in the top bar to tick or untick corners.
3. Tap a node, then **Edit**, and type into its corner fields. On the map a corner text shows as a small bud on that corner of the node, cut to 2–3 words followed by "…". The full text stays in the Edit sheet.

Unticking a corner only hides it. What you typed stays saved.

### How many boxes?

Each map is one document in your database, so the limit is the size of that document, not a server.

| | |
| --- | --- |
| Maps | As many as you like |
| Boxes per map | Warning at **800**, comfortable up to **1,000**, hard stop at **1,500** |
| Text per box | 200 characters (note: 1,000) |
| Document size | stays under about 900 KB (Firestore's own limit is 1 MiB) |

The screen only draws the boxes you can see, so a 1,000-box map stays smooth. If you need more, split it into several maps (for example one per project).

---

## Math lab

Type equations and see them drawn. It works offline. Equations are remembered on the phone.

* **2D graph**: drag to move, pinch to zoom. Tap the graph to place the start point of a differential equation.
* **3D graph**: drag to turn, pinch to zoom. Wireframe and Sharper switches are under the graph.
* Letters that are not x, y, z become **sliders** (for example `y = a*sin(b*x)` gives sliders for a and b).
* The chips under the equations add pieces at the cursor (sin, ln, diff, integral...) or fill in a ready-made example (circle, sphere, torus, helix...).

### What you can type

| Kind | Example |
| --- | --- |
| Curve | `y = x^3 - 3x`, `sin(x)/x` |
| Any x-y equation | `x^2 + y^2 = 9`, `x*y = 1` |
| Shaded region | `y > x^2`, `x^2 + y^2 <= 9` |
| Polar | `r = 1 + cos(theta)` |
| Parametric (2D) | `(cos(t), sin(2*t))`, add `for t in [0, 4*pi]` for a range |
| Differential equation | `y' = y - x` (slope field plus a solution through the point you tap) |
| Area | `integral(x^2, x, 0, 3)` shades the area and shows its value |
| Surface | `z = sin(x)*cos(y)` |
| Solid | `x^2 + y^2 + z^2 = 9`, `(sqrt(x^2+y^2) - 3)^2 + z^2 = 1` |
| 3D curve | `(cos(t), sin(t), t/3) for t in [0, 6*pi]` |
| Parametric surface | `(3*cos(u)*sin(v), 3*sin(u)*sin(v), 3*cos(v))` |
| Where equations meet | `x^2 + y^2 = 4 ; y = x` (points), `x^2+y^2+z^2 = 9 ; z = 1` (a curve), three equations (points) |

Calculus is built in: `diff(f, x)` (derivative, add `, 2` for the second), `integral(f, x)` (antiderivative), `integral(f, x, a, b)` (number), `sum(f, k, 1, 10)`.
The row shows what a derivative or antiderivative worked out to.

Functions: sin cos tan sec csc cot asin acos atan sinh cosh tanh sqrt cbrt abs exp ln log10 log2 log(x, base) floor ceil round sign min max atan2. Constants: `pi`, `e`.
`2x`, `3(x+1)`, `sinx` and `x^2` all work. A 2D equation typed in the 3D tab is stretched along z (for example `x^2 + y^2 = 4` becomes a cylinder).

### What it can and cannot do

**Can:** everything in the table above, with real numbers, in the window you choose.

**Cannot:**

* Solve in closed form. It draws solutions and finds numbers, it does not write "x = ...".
* More than three variables (no 4D), and no complex numbers.
* Find every antiderivative. Some (like `e^(x^2)`) have no formula. Use the numeric form `integral(f, x, a, b)` instead.
* Guarantee that nothing is missed. It samples on a grid, so a very thin surface, a sharp spike, or a curve that only just touches another can be skipped. Zoom in or shrink the box to see more.
* Draw outside the window or box. On a phone the 3D grid is about 90x90 for surfaces and 40x40x40 for solids (64 with **Sharper**).
* Equation limits: up to 8 rows, and up to 3 equations joined with `;`.


## Physics equations in the Math lab

Under the palette in both tabs there are ready-made groups. Tap one to fill a row, then drag the sliders.

2D tab:
- **Oscillations**: simple harmonic motion `y'' = -w^2*y`, damped, driven, pendulum (any angle), Van der Pol, falling with drag. These are solved step by step; x is time. `v` means the speed `y'`. The solid line is y, the dashed line is its slope. They start at x = 0 with the sliders `y0` (position) and `v0` (speed). A phase portrait chip draws position against speed.
- **Growth & decay**: logistic growth, radioactive decay, Newton's cooling (tap the graph to choose where the solution starts).
- **Heat & waves**: heat spreading from a point and heat in a rod (slider `s` is time), travelling and standing waves.
- **Schrödinger**: the oscillator equation solved numerically (slide the energy `q` to 0.5, 2.5, 4.5 and watch only those stay bounded), particle in a box, oscillator states, hydrogen 1s.
- **Relativity**: time dilation, length contraction, E = mc², relativistic vs Newtonian energy, adding speeds, clock rate near a mass, and an orbit that turns (Mercury's perihelion). Einstein's field equations cannot be drawn directly, so these show what they predict.

3D tab: heat spreading and fading (y is time), a heated plate, waves, a spreading wave packet, two states beating in a box, two-source interference, space curved by a mass, a gravity well and a light cone.
