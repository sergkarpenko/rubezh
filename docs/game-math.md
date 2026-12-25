# The Mathematics of “Rubizh”

English version · [Українська версія](game-math.uk.md)

A guide to the algorithms and formulas the game uses when it calculates something: who sees whom, whether a shot hits, how a map is built, how much a recruit costs.

“Rubizh” is a turn-based tactical game that runs in a browser. A squad of operatives defends a city from creatures that come through the Rift: on the city map the player tracks Rift probes, sends interceptors and missions, and each mission is a battle on a square grid, usually 20 × 20 cells. All the rules live in a small “core” of pure TypeScript ([`src/core/`](../src/core/)) that never touches the screen, so every formula below can be read in one place and run on its own.

The guide is written for a student who has not seen the code. Each topic follows the same order: **what is computed**, **the formula**, **what the variables mean**, **a short example with numbers**, and **the file to open**. The numbers describe version 1.14.0 of the game. Every example was produced by calling the game’s own functions, so it shows what the game really computes (see [Appendix B](#appendix-b-how-the-examples-were-checked)).

## Contents

1. [Determinism and randomness](#1-determinism-and-randomness)
2. [Grid geometry](#2-grid-geometry)
3. [Line of sight and fog of war](#3-line-of-sight-and-fog-of-war)
4. [Movement and pathfinding](#4-movement-and-pathfinding)
5. [Shooting: cover, hit chance, damage](#5-shooting-cover-hit-chance-damage)
6. [How the computer decides](#6-how-the-computer-decides)
7. [Building a battle](#7-building-a-battle)
8. [The city map: probes, radar, interception](#8-the-city-map-probes-radar-interception)
9. [Campaign meters: threat, trust, score](#9-campaign-meters-threat-trust-score)
10. [Economy](#10-economy)
11. [Progression and timers](#11-progression-and-timers)
12. [Presentation math](#12-presentation-math)

Appendices: [A. File map](#appendix-a-file-map) · [B. How the examples were checked](#appendix-b-how-the-examples-were-checked)

### Notation

| Symbol | Meaning |
| --- | --- |
| $(x, y)$ | A grid cell. $x$ grows to the right, $y$ grows downwards, both start at 0. |
| $\lfloor a \rfloor$, $\lceil a \rceil$ | Round down, round up. |
| $\operatorname{round}(a)$ | Round to the nearest integer; exactly one half rounds up (JavaScript `Math.round`). |
| $\operatorname{clamp}(a, \mathit{lo}, \mathit{hi})$ | $\min(\mathit{hi}, \max(\mathit{lo}, a))$: keep $a$ inside the interval. |
| $u$ | One number from the random generator, uniform on $[0, 1)$. |
| $\oplus$, $\gg$ | Bitwise exclusive OR; shift right, filling with zeros. |
| AP, HP | Action points (what a unit can do in a turn) and hit points (health). |

---

## 1. Determinism and randomness

### 1.1 The rule: seed + actions = the same result

**What it is.** The core never asks the browser for a random number or for the time. Every random decision takes the next number from a generator that is part of the saved game. Start two games from the same seed, repeat the same actions, and every shot, map and probe is identical.

**Why it matters.** A saved game continues exactly where it stopped. A bug can be replayed. A test can state “this shot hits”. And balance can be measured: a bot plays thousands of seeded campaigns, a number in the rules is changed, the same campaigns are played again, and the difference is caused by the change and not by luck.

### 1.2 The generator: mulberry32

**What is computed.** A sequence of numbers $u_1, u_2, \dots$ in $[0, 1)$ that looks random but is fully determined by a 32-bit seed.

**Formula.** The generator keeps one 32-bit integer $s$ (at the start $s$ is the seed). All arithmetic is modulo $2^{32}$. Each call does:

$$
\begin{aligned}
s &\leftarrow s + \mathtt{6D2B79F5}_{16} \\
t &\leftarrow \bigl(s \oplus (s \gg 15)\bigr) \cdot (s \mid 1) \\
t &\leftarrow \Bigl(t + \bigl(t \oplus (t \gg 7)\bigr) \cdot (t \mid 61)\Bigr) \oplus t \\
u &= \frac{t \oplus (t \gg 14)}{2^{32}}
\end{aligned}
$$

**Variables.** $s$ is the state that goes into the saved game; $t$ is a scratch value; $\mid$ is bitwise OR. The first line walks through all $2^{32}$ states one after another (the added constant is odd), the other lines scramble the state so that neighbouring states give unrelated outputs.

**Example.** Seed 42. After the first call $s = 42 + 1\thinspace 831\thinspace 565\thinspace 813 = 1\thinspace 831\thinspace 565\thinspace 855$, the scrambled value is $2\thinspace 581\thinspace 720\thinspace 956$, and $u_1 = 2\thinspace 581\thinspace 720\thinspace 956 / 2^{32} = 0.6011\ldots$ The first three numbers are $0.6011$, $0.4483$, $0.8525$.

**Source.** `mulberry32` in [`src/core/combat.ts`](../src/core/combat.ts).

### 1.3 From a uniform number to a game decision

Four small recipes turn $u$ into everything random in the game.

| Decision | Formula | Used for |
| --- | --- | --- |
| An event with probability $p$ | happens when $u \lt p$ | a hit, a probe appearing, a champion |
| A whole number from $a$ to $b$ | $a + \lfloor u \cdot (b - a + 1) \rfloor$ | damage of a hit |
| One of $n$ list items | item number $\lfloor u \cdot n \rfloor$ (counting from 0) | enemy kind, map cell, district |
| A random order of $n$ items | for $i = n-1, \dots, 1$: swap items $i$ and $\lfloor u \cdot (i + 1) \rfloor$ | the Fisher–Yates shuffle of enemy broods |

**Example.** A rifle deals 3 to 6 damage: $a = 3$, $b = 6$, so the damage is $3 + \lfloor 4u \rfloor$. A generator seeded with 7 gives $u = 0.012,\ 0.062,\ 0.977,\ 0.699$, and the damages are $3, 3, 6, 5$. Each of the four values has the same probability $1/4$ because $\lfloor 4u \rfloor$ cuts $[0, 1)$ into four equal pieces.

**Source.** `fireOnce` in [`src/core/combat.ts`](../src/core/combat.ts); `enemyMix` in [`src/core/enemies.ts`](../src/core/enemies.ts); `mixedBroods` in [`src/core/broods.ts`](../src/core/broods.ts).

### 1.4 Separate streams and hashing

**What it is.** If one generator served the whole game, adding a single random decorative barrel to a map would shift every later number, and every battle would play out differently. So each subsystem has its own generator, and the seeds of these generators are derived from one another by simple hash functions.

**Formulas.**

- *Salted stream.* A subsystem takes the mission seed and a fixed constant (a “salt”) and starts its own generator from $\mathit{seed} \oplus \mathit{salt}$. The enemy line-up uses the salt $\mathtt{9E3779B9}_{16}$, low obstacles and district features use others.
- *Seed from text (FNV-1a).* A battle needs a seed that depends on which probe was attacked and when. The game writes these facts as a string and hashes it. Start with $h = \mathtt{811C9DC5}_{16}$ and for every character code $c$ do

$$
h \leftarrow \bigl((h \oplus c) \cdot \mathtt{01000193}_{16}\bigr) \bmod 2^{32}
$$

- *Multiplicative hashing.* To choose a name from a pool without spending a random number, the seed is multiplied by a large odd constant and reduced: $\mathit{index} = \bigl((\mathit{seed} \cdot \mathtt{9E3779B1}_{16}) \bmod 2^{32}\bigr) \bmod n$. The constant $2\thinspace 654\thinspace 435\thinspace 761$ is a prime close to $2^{32}/\varphi$, where $\varphi$ is the golden ratio; multiplying by it spreads nearby seeds far apart. Pilot call signs are chosen this way: pilot number $j$ gets name $(\mathit{index} + j - 1) \bmod n$. Enemy names use the same idea with other constants.

**Example.** The first probe of a game is attacked at minute 1440 (the start of day 2). The hashed string is `ufo1:1440` and the mission seed is $2\thinspace 157\thinspace 930\thinspace 961$. The map, the landing corner, the enemy line-up and the dice of the battle all follow from this one number.

**Source.** `textSeed`, `missionSeed` in [`src/core/mission.ts`](../src/core/mission.ts); `incidentSeed` in [`src/core/incidents.ts`](../src/core/incidents.ts); `pilotCallsign` in [`src/core/intercept.ts`](../src/core/intercept.ts).

---

## 2. Grid geometry

### 2.1 Two ways to measure distance

**What is computed.** How far apart two cells are. The game uses two different answers for two different questions.

**Formulas.** For cells $a = (x_a, y_a)$ and $b = (x_b, y_b)$ let $\Delta x = \lvert x_a - x_b \rvert$ and $\Delta y = \lvert y_a - y_b \rvert$.

$$
d_{\infty}(a, b) = \max(\Delta x, \Delta y) \qquad d_{1}(a, b) = \Delta x + \Delta y
$$

**Variables.** $d_{\infty}$ is the Chebyshev distance (“king moves” in chess). It answers *can I reach it from here?* for ranges: weapon range, view radius, grenade throw, radar. $d_{1}$ is the Manhattan distance (“taxi blocks”). It counts steps, because units walk only up, down, left and right.

**Example.** From $(2, 3)$ to $(7, 5)$: $\Delta x = 5$, $\Delta y = 2$, so $d_{\infty} = 5$ and $d_{1} = 7$. A rifle with range 12 reaches the target; walking there costs at least 7 steps.

A consequence worth remembering: with $d_{\infty}$ a “circle” of radius $r$ is a square of $(2r + 1) \times (2r + 1)$ cells, and the diagonal neighbour is at distance 1 for a shot but two steps away for a walk.

**Source.** `distance` in [`src/core/combat.ts`](../src/core/combat.ts).

### 2.2 A map that wraps around

**What is computed.** Distance on the city map, which is 16 cells wide and 9 high. Its left and right edges are joined: the map is the side of a cylinder.

**Formula.**

$$
d_{\mathit{wrap}}(a, b) = \max\bigl(\min(\Delta x,\ 16 - \Delta x),\ \Delta y\bigr)
$$

**Example.** Cells $(1, 4)$ and $(15, 6)$: $\Delta x = 14$, but going the other way round it is $16 - 14 = 2$; $\Delta y = 2$; the distance is 2.

**Source.** `chebyshevWrap` in [`src/core/geo.ts`](../src/core/geo.ts).

### 2.3 Bresenham’s line

**What is computed.** The cells that a straight segment between two cells passes through. Sight, fire and beams all need it.

**Algorithm.** Let $\mathit{dx} = \lvert x_1 - x_0 \rvert$, $\mathit{dy} = \lvert y_1 - y_0 \rvert$, let $s_x$ and $s_y$ be $+1$ or $-1$ (the direction along each axis) and let the error term start at $\mathit{err} = \mathit{dx} - \mathit{dy}$. Repeat exactly $\max(\mathit{dx}, \mathit{dy}) + 1$ times:

1. Output the current cell $(x, y)$.
2. Let $e = 2 \cdot \mathit{err}$.
3. If $e \gt -\mathit{dy}$: subtract $\mathit{dy}$ from $\mathit{err}$ and move $x$ by $s_x$.
4. If $e \lt \mathit{dx}$: add $\mathit{dx}$ to $\mathit{err}$ and move $y$ by $s_y$.

The error term remembers how far the drawn cells have drifted from the true line; whole numbers are enough, no fractions appear.

**Example.** From $(0, 0)$ to $(5, 2)$ the line is $(0,0), (1,0), (2,1), (3,1), (4,2), (5,2)$:

```text
     x: 0 1 2 3 4 5
y = 0   # # . . . .
y = 1   . . # # . .
y = 2   . . . . # #
```

**A subtle point: the line depends on direction.** From $(0, 0)$ to $(2, 1)$ the algorithm visits $(1, 0)$ in the middle, but from $(2, 1)$ back to $(0, 0)$ it visits $(1, 1)$. If sight used one direction only, A could see B while B could not see A. The game’s rule: *a line is clear if it is clear in at least one of the two directions.* The rule is symmetric by construction. In the example a single wall on $(1, 0)$ or on $(1, 1)$ does not block the view; both walls together do.

**Source.** `bresenham`, `lineCells`, `lineClear` in [`src/core/combat.ts`](../src/core/combat.ts).

### 2.4 Shapes built from distances

| Shape | Definition | Used for |
| --- | --- | --- |
| Cross (5 cells) | cells with $d_{1} \le 1$ from the centre | grenade, exploding barrel, smoke cloud |
| Square 3 × 3 | cells with $d_{\infty} \le 1$ | lantern light, web, clean landing zones |
| Ring | cells with $d_{\infty}$ exactly $r$ | placing extra enemies around a full spawn zone: rings $r = 2, 3, \dots$ are scanned in order |
| Ray | $c + k \cdot (d_x, d_y)$ for $k = 1, 2, \dots$ in one of 8 directions | steam jet of the ‘Geyser’ |
| Beam | the Bresenham line from the shooter through the target, continued to the weapon range | a boss’s beam hits every operative on it |
| Mirror | $x' = x_{\mathit{from}} + x_{\mathit{to}} - x$ along an axis where the two corners differ (the same for $y$); otherwise the coordinate is kept | moving a landing zone to another map corner |

**Beam formula.** The line must continue past the target. With $\mathit{len} = d_{\infty}(\mathit{from}, \mathit{to})$ the game takes $k = \lceil \mathit{range} / \mathit{len} \rceil$, the far point $\mathit{far} = \mathit{from} + k \cdot (\mathit{to} - \mathit{from})$, draws the Bresenham line to $\mathit{far}$ and cuts it at the weapon range or at the first wall.

**Example.** A beam from $(2, 2)$ through $(4, 3)$ with range 8: $\mathit{len} = 2$, $k = 4$, $\mathit{far} = (10, 6)$; the cells are $(3,2), (4,3), (5,3), (6,4), (7,4), (8,5), (9,5), (10,6)$.

**Source.** `grenadeZone`, `jetCells`, `beamCells` in [`src/core/combat.ts`](../src/core/combat.ts); `overflowCells` in [`src/core/mission.ts`](../src/core/mission.ts); `mirrorZone` in [`src/core/landing.ts`](../src/core/landing.ts).

---

## 3. Line of sight and fog of war

### 3.1 View radius

**What is computed.** Whether a cell is close enough for a unit to see at all.

**Formula.** A cell $c$ is *in view* of a unit standing on $p$ when

$$
d_{\infty}(p, c) \le R \quad \text{or} \quad \bigl(d_{\infty}(p, c) \le 12 \ \text{and}\ c \ \text{is lit by a lantern}\bigr)
$$

**Variables.** $R$ is the view radius: 12 on most maps, 8 in the dark Slums, and 2 more for a unit standing on a balcony in the Spires.

**Source.** `viewRange`, `inViewRange` in [`src/core/combat.ts`](../src/core/combat.ts).

### 3.2 Line of sight

**What is computed.** Whether something stands between two cells.

**Rule.** Take the Bresenham line between the cells and look only at its inner cells (the two ends do not count). The line is clear if no inner cell holds a wall, a smoke cloud or a *blocker*. As in 2.3, it is enough that the line is clear in one of the two directions. Low obstacles and water never block sight.

A blocker is a unit that hides what is behind it. For a given side the blockers are its own living units and those enemy units the side can currently see.

**Example.** A viewer `@` stands on $(3, 5)$ of an empty 20 × 20 map with one wall `#` on $(5, 5)$. Of the 288 cells within radius 12 the viewer sees 254 (dots); the wall itself is visible but it throws a widening shadow of 34 cells:

```text
        x: 0 . . . . 5 . . . . 10. . . . 15
y = 2      . . . . . . . . . . . . . . . .
y = 3      . . . . . . . . . . . .
y = 4      . . . . . . . .
y = 5      . . . @ . #
y = 6      . . . . . . . .
y = 7      . . . . . . . . . . . .
y = 8      . . . . . . . . . . . . . . . .
```

**Source.** `hasLineOfSight` in [`src/core/combat.ts`](../src/core/combat.ts); `computeVisibleCells` in [`src/core/map.ts`](../src/core/map.ts).

### 3.3 Which enemies a side sees: a definition that cannot leak

**The problem.** Units block sight. But if an enemy that the player cannot see blocked the player’s view, the dark gap in the visible area would give its position away.

**Definition.** A viewer $v$ sees a cell $c$ when $c$ is in view and the line $v \to c$ (or $c \to v$) has no wall, no smoke, no unit of $v$’s own side, and no enemy standing on a cell that $v$ already sees.

This definition refers to itself, yet it is sound. Every inner cell of a Bresenham line is strictly closer to $v$ (in $d_{\infty}$) than the end $c$, so “does $v$ see $c$?” only ever asks about nearer cells and the recursion must stop. The code keeps the answers in a table, so each cell is evaluated once per viewer. The result depends only on units the side has a right to know about.

This recursion answers one question: which enemies are seen. An enemy is *seen by the side* when at least one of its living units that have sight sees the enemy’s cell.

**The fog of a side** is then drawn with the rule of 3.2, where the blockers are the side’s own units and the enemies seen by the side: it is the union, over the living units that have sight, of the cells in view with a clear line, plus the cells of the seen enemies.

**Special cases.** A smoke cloud blocks lines for both sides, and a unit inside a cloud sees and is seen only at distance 1. A Wraith (and an operative in a Shadow Cloak) is invisible until it attacks or an enemy stands next to it ($d_{\infty} \le 1$). The Rift Anchor, a shield node of the Heart and the Defense generator have no sight: they block lines, but see nothing themselves and reveal no cells to their side. Nor do they expose an invisible unit next to them: only a living enemy unit that has sight does.

**Source.** `sightOf`, `firstPassSees`, `hiddenFrom` in [`src/core/combat.ts`](../src/core/combat.ts); `sideVisibleCells` in [`src/core/map.ts`](../src/core/map.ts).

---

## 4. Movement and pathfinding

### 4.1 The movement model

A unit steps to one of four neighbouring cells (no diagonal steps). Every step costs 1 AP. Walls, low obstacles, water and cells occupied by a unit cannot be entered. The cost of a path is its number of steps.

### 4.2 Shortest path: A\*

**What is computed.** A shortest path from a start cell to a goal cell around obstacles, or the answer “no path”.

**Formula.** For every discovered cell $n$ the algorithm keeps

$$
f(n) = g(n) + h(n), \qquad h(n) = d_{1}(n, \mathit{goal})
$$

**Variables.** $g(n)$ is the number of steps on the best known route from the start to $n$. $h(n)$ is a guess of what is left: the Manhattan distance, which is the true remaining cost if there were no obstacles. A\* always expands the discovered cell with the smallest $f$ and stops when that cell is the goal.

**Why the answer is optimal.** The guess $h$ never overestimates (obstacles can only make the way longer) and it changes by at most 1 per step. With such a guess the first time the goal is expanded its $g$ is the shortest possible length.

**Implementation notes.** The list of discovered cells is a plain array scanned for the minimum; on a 20 × 20 map (400 cells) that is fast enough. Neighbours are always tried in the order right, left, down, up, so equal-length paths are resolved the same way every time. The search gives up after 2000 expanded cells.

**Example.** Walls on $(3, 0), (3, 1), (3, 2), (3, 3)$; start `S` $= (1, 1)$, goal `G` $= (5, 1)$. The Manhattan distance is 4, but the wall forces a detour. The path found has 10 steps and costs 10 AP:

```text
     x: 0 1 2 3 4 5
y = 0   . . . # . .
y = 1   . S 1 # . G
y = 2   . . 2 # . 9
y = 3   . . 3 # . 8
y = 4   . . 4 5 6 7
```

**Source.** `findPath`, `pathApCost` in [`src/core/map.ts`](../src/core/map.ts).

### 4.3 Everything reachable this turn: breadth-first search

**What is computed.** The set of cells a unit can reach with its AP, shown to the player as the green movement zone.

**Algorithm.** Breadth-first search (BFS) in layers. Layer 1 is the free neighbours of the start. Layer $d + 1$ is the free, not yet visited neighbours of layer $d$. Stop after $\lfloor \mathit{AP} / 1 \rfloor$ layers. A cell in layer $d$ is exactly $d$ steps away.

**Example.** On open ground the cells reachable in at most $n$ steps form a diamond of $2n(n + 1)$ cells. With 4 AP that is $2 \cdot 4 \cdot 5 = 40$ cells; the game returns the same 40.

**Fog-aware planning.** For the player’s squad, a unit hidden in the fog does not cut the zone and does not bend the planned path, otherwise the shape of the zone would reveal it. If the walker then bumps into the hidden unit, the move simply stops one cell earlier.

**Other uses of BFS in the game.** Checking that a generated map is connected (7.4); finding a route for an enemy that avoids cells covered by overwatch (6.4); setting the speed of the Rift Courier, which must reach its exit in about six turns: $\mathit{AP} = \max\bigl(1, \operatorname{round}(d / 6)\bigr)$, where $d$ is the BFS distance to the exit.

**Source.** `reachableCells` in [`src/core/map.ts`](../src/core/map.ts); `reachable`, `pathAvoiding` in [`src/core/ai-utils.ts`](../src/core/ai-utils.ts); `reachable`, `courierAp` in [`src/core/mission.ts`](../src/core/mission.ts).

---

## 5. Shooting: cover, hit chance, damage

### 5.1 Cover: a 45° test without trigonometry

**What is computed.** Whether an obstacle next to the target protects it from a given shooter.

**Formula.** Let $b = \mathit{shooter} - \mathit{target}$ and let $a$ be the step from the target to one of its eight neighbouring cells. The neighbour lies “towards the shooter” when the angle between $a$ and $b$ is at most 45°:

$$
a \cdot b \gt 0 \quad \text{and} \quad 2\thinspace (a \cdot b)^2 \ge \lvert a \rvert^2\thinspace \lvert b \rvert^2
$$

**Where it comes from.** The angle $\theta$ between two vectors satisfies $\cos\theta = \dfrac{a \cdot b}{\lvert a \rvert \lvert b \rvert}$, and $\theta \le 45^\circ$ means $\cos\theta \ge \tfrac{1}{\sqrt{2}}$. For a positive dot product both sides can be squared, which removes the square roots. Only whole numbers remain, so the boundary case of exactly 45° is decided exactly, with no rounding error.

**Variables.** $a \cdot b = a_x b_x + a_y b_y$ is the dot product, $\lvert a \rvert^2 = a_x^2 + a_y^2$. A wall in such a neighbour gives *full* cover, a low obstacle gives *half* cover; of several the strongest counts; none means the target is *flanked*. A shooter in a cell next to the target always flanks it.

**Example.** The target is on $(10, 10)$ and a wall on $(11, 10)$, so $a = (1, 0)$.

| Shooter | $b$ | $a \cdot b$ | $2(a \cdot b)^2$ | $\lvert a \rvert^2 \lvert b \rvert^2$ | Result |
| --- | --- | --- | --- | --- | --- |
| $(15, 10)$ | $(5, 0)$ | 5 | 50 | 25 | full cover |
| $(15, 15)$ | $(5, 5)$ | 5 | 50 | 50 | full cover (exactly 45°) |
| $(14, 15)$ | $(4, 5)$ | 4 | 32 | 41 | flanked |
| $(5, 10)$ | $(-5, 0)$ | −5 | – | – | flanked (wall is behind) |

**Source.** `coverOf`, `shotCover` in [`src/core/combat.ts`](../src/core/combat.ts).

### 5.2 Hit chance

**What is computed.** The probability that one bullet hits.

**Formula.**

$$
p = \operatorname{clamp}\bigl((A + B) \cdot m \cdot c \cdot e,\ \ 0.02,\ \ 0.95\bigr)
$$

**Variables.**

| Symbol | Meaning | Values |
| --- | --- | --- |
| $A$ | accuracy of the shooter | 0.60 for a recruit, +0.03 per rank, +0.05 with a Cybernetic Eye (at most 0.95); enemies 0.40–0.85 |
| $B$ | bonuses added to accuracy | balcony +0.10, scope +0.10, squad doctrine +0.10 |
| $m$ | multiplier of the firing mode | see the weapon table |
| $c$ | cover of the target | flanked 1.2, half cover 0.75, full cover 0.5 |
| $e$ | evasion of the target | 1 normally, 0.8 for the Shadow brood, 0.6 for its champion |

Distance is not in the formula: inside the weapon’s range a far shot is as good as a near one. The clamp guarantees that no shot is hopeless (at least 2 %) and none is certain (at most 95 %). Melee weapons (range 1) ignore cover: $c = 1$.

| Weapon | Damage | Range | Mode: AP cost, $m$, bullets |
| --- | --- | --- | --- |
| AR-14 ‘Temper’ (rifle) | 3–6 | 12 | Snap: 3 AP, 0.8, 1 · Aimed: 5 AP, 1.15, 1 · Burst: 4 AP, 0.5, 3 |
| ‘Squall’ shotgun | 4–8 | 6 | Snap only: 3 AP, 1.0, 1 |
| ‘Needle’ rifle | 4–7 | 18 | Aimed only: 6 AP, 1.3, 1 |
| ‘Hail’ machine gun | 3–5 | 12 | Burst only: 5 AP, 0.6, 4 |

**Examples** (a recruit, $A = 0.6$, with the rifle).

- Aimed shot at a target in half cover: $0.6 \cdot 1.15 \cdot 0.75 = 0.5175$.
- Aimed shot at a flanked target: $0.6 \cdot 1.15 \cdot 1.2 = 0.828$.
- Burst at a flanked target: $0.6 \cdot 0.5 \cdot 1.2 = 0.36$ for each of the three bullets.
- A veteran sniper ($A = 0.69$) with the ‘Needle’ at a flanked target: $0.69 \cdot 1.3 \cdot 1.2 = 1.076$, clamped to $0.95$.

**Overwatch.** A unit on overwatch fires one shot at an enemy that moves within its weapon range, on a clear line, where the unit or its side can see it: a Snap shot, or the only mode of a single-mode weapon. The chance gets one more factor, the reaction penalty $0.7$ (1 for the Sentinel specialization, 0.85 with the second tier of the squad’s Overwatch doctrine): for a recruit against a target in half cover $0.6 \cdot 0.8 \cdot 0.7 \cdot 0.75 = 0.252$.

**Source.** `calculateHitChance`, `fireReaction`, `COVER_MULT` in [`src/core/combat.ts`](../src/core/combat.ts); weapons in [`src/core/weapons.ts`](../src/core/weapons.ts).

### 5.3 Damage of one hit

**What is computed.** How many HP the target loses when a bullet hits.

**Formula.** In this order:

$$
\begin{aligned}
D_0 &= \bigl\lfloor \bigl(d_{\min} + \lfloor u \cdot (d_{\max} - d_{\min} + 1) \rfloor\bigr) \cdot k \bigr\rfloor + \mathit{bonus} \\
D_1 &= \max(1,\ D_0 - \mathit{armor}) \quad \text{if the target has armor, otherwise } D_1 = D_0 \\
D_2 &= D_1 - \min(\mathit{ward},\ D_1)
\end{aligned}
$$

**Variables.** $d_{\min}, d_{\max}$ are the weapon’s damage limits; $u$ is a fresh random number; $k$ is 1.5 for a sniper’s Precise Shot (2 for the Hunter specialization) and 1 otherwise; $\mathit{bonus}$ is +1 for the Ash brood and +3 for venom ammunition (only on the unit’s first hit of a battle). Armor subtracts a fixed amount but a hit always does at least 1. A one-use Shield sets the whole hit to 0 before the last line. A Ward is a magical buffer: it soaks up damage until it runs out.

**Examples.**

- A rifle roll of 4 against a Golem (armor 2): $4 - 2 = 2$. A roll of 3: $\max(1, 1) = 1$. Over many hits the four rifle rolls 3, 4, 5, 6 become 1, 2, 3, 4.
- Precise Shot with the rifle: rolls 3, 4, 5, 6 become $\lfloor 4.5 \rfloor, 6, \lfloor 7.5 \rfloor, 9 = 4, 6, 7, 9$.

**Order of random numbers.** The hit roll comes first; the damage roll is made only after a hit. The order is fixed, otherwise the same seed could not reproduce the same battle.

**Source.** `fireOnce`, `wardAbsorb`, `preciseShot` in [`src/core/combat.ts`](../src/core/combat.ts).

### 5.4 Bursts and expected damage

**What is computed.** What a firing mode is worth on average. The game does not store these numbers; they follow from 5.2 and 5.3 and explain why the modes are balanced the way they are.

**Formulas.** For $n$ bullets that each hit with probability $p$ and deal $d_{\min} \ldots d_{\max}$:

$$
P(\text{at least one hit}) = 1 - (1 - p)^n \qquad E[\text{damage}] = n \cdot p \cdot \frac{d_{\min} + d_{\max}}{2}
$$

**Example.** A recruit with the rifle fires at a flanked target without armor (average damage of a hit is 4.5).

| Mode | AP | $p$ per bullet | $P(\ge 1 \text{ hit})$ | Expected damage | Per AP | 200 000 simulated attacks |
| --- | --- | --- | --- | --- | --- | --- |
| Snap | 3 | 0.576 | 0.576 | 2.59 | 0.86 | 2.59 |
| Aimed | 5 | 0.828 | 0.828 | 3.73 | 0.75 | 3.73 |
| Burst | 4 | 0.36 | 0.738 | 4.86 | 1.22 | 4.85 |

The burst deals the most damage on average, both per action and per AP. The aimed shot is the most reliable single hit, yet per AP it is the least efficient: a snap shot is cheap enough to be the better bargain. Armor changes the picture: against armor 2 the average hit drops from 4.5 to 2.5 and the burst from 4.86 to 2.70.

**Source.** `resolveAttack` in [`src/core/combat.ts`](../src/core/combat.ts) (the last column was measured by calling it).

### 5.5 Area damage

**Grenade.** One random roll, 3 to 5, for the whole cross of five cells. Everybody in the cross, friends included, takes the same damage. Armor does not reduce it; a Shield or a Ward does.

**Chain reaction.** A barrel inside a blast explodes with its own roll and its own cross, which may contain the next barrel. The code processes barrels in a queue, which is again a breadth-first search, this time over barrels.

**Steam jet.** One roll, 4 to 7, for everybody on a ray of 3 cells. Here armor does apply: $\max(1, D - \mathit{armor})$ for each target.

**Example.** A grenade is thrown at two enemies standing in one cross, one of them with armor 2. The roll is 3: both lose 3 HP. Over 30 000 throws the rolls 3, 4 and 5 appeared 9930, 9943 and 10 127 times, one third each.

**Source.** `blast`, `throwGrenade`, `explodeChain`, `barrelChainZone`, `steamJet` in [`src/core/combat.ts`](../src/core/combat.ts).

---

## 6. How the computer decides

The enemies, and the “Auto” mode that can lead the player’s squad, do not search through future turns. They follow *greedy* rules: look at the current position, score the options, take the best one. Each call performs one action of one unit. The computer picks its targets only among the units its side sees (Section 3). There is one simplification: when an enemy plans a path, every unit on the map is an obstacle, including operatives it has not seen yet, so its route may bend around a hidden unit.

### 6.1 Target and firing mode

The basic target is the nearest visible enemy: the one with the smallest $d_{\infty}$. The firing mode is the first affordable one in the fixed order Burst, Aimed, Snap, which is the order of expected damage in table 5.4.

**Source.** `nearestEnemy`, `bestShootMode`, `MODE_PRIORITY` in [`src/core/ai-utils.ts`](../src/core/ai-utils.ts).

### 6.2 Choosing a cell: comparing lists of numbers

**What is computed.** The best cell to stop on when advancing towards a target.

**Formula.** Every candidate cell gets a key, a list of five numbers:

$$
K = (\thinspace \mathit{cover},\ \mathit{fire},\ -d,\ \mathit{balcony},\ -\mathit{steps}\thinspace )
$$

Two keys are compared *lexicographically*, like words in a dictionary: the first position where they differ decides, and the bigger number wins.

**Variables.** $\mathit{cover}$ is 3 if no visible enemy can shoot at the cell, otherwise the worst cover the cell gives against those who can (2 full, 1 half, 0 flanked). $\mathit{fire}$ is 1 if the unit could still shoot at its target from the cell. $d$ is the distance to the target, $\mathit{balcony}$ is 1 for a balcony cell, $\mathit{steps}$ is the path length. The candidates are the cells reachable this turn that are closer to the target than the unit is now and at most one cell farther from the target than where the straight greedy path would end.

**Example.** $(2, 0, -5, 0, -3)$ beats $(1, 1, -1, 0, -2)$: full cover is preferred to a closer cell with a shot. Among cells with equal cover, the one that allows a shot wins.

Lexicographic keys are a simple way to state priorities (“safety first, then a shot, then closeness”) without inventing weights for a single formula.

**Source.** `coverStep`, `coverRank`, `better` in [`src/core/ai-utils.ts`](../src/core/ai-utils.ts).

### 6.3 Thresholds

| Rule | Condition |
| --- | --- |
| A wounded enemy retreats (once per battle) | $\mathit{HP} \le 0.5 \cdot \mathit{HP}_{\max}$ and no ally within distance 3 |
| …unless it can kill first | the target’s $\mathit{HP} \le d_{\max} + \mathit{bonus} - \mathit{armor}$ |
| The Eye backs away | the nearest visible operative is closer than 6 |
| A Hound charges through overwatch | only at a target with $\mathit{HP} \le 0.5 \cdot \mathit{HP}_{\max}$ |
| An enemy waits for overwatch to end | at most 2 of its own turns in a row |

**Source.** `retreatStep` and the constants at the top of [`src/core/ai.ts`](../src/core/ai.ts).

### 6.4 The overwatch zone

**What is computed.** The set of cells where a step would draw a reaction shot.

**Definition.** A cell is in the zone if some visible enemy on overwatch has it within weapon range, has a clear line of fire to it and sees it (itself or through its side). The computer first tries to find a path (BFS) that avoids the zone. If none exists it waits in cover.

**Source.** `overwatchZone`, `pathAvoiding` in [`src/core/ai-utils.ts`](../src/core/ai-utils.ts).

### 6.5 Shooting a barrel

An enemy shoots a barrel when at least two operatives and none of its own units stand in the blast (chain included). A barrel is destroyed by a single hit, so the mode is chosen by the chance of *at least one* hit, $1 - (1 - p)^n$, not by expected damage.

**Source.** `barrelStep` in [`src/core/ai.ts`](../src/core/ai.ts).

### 6.6 A swarm surrounds its target

**What is computed.** Where each of three Drones wants to stand around a common target.

**Formula.** The eight directions are numbered clockwise on the screen: $0 = (1, 0)$, $1 = (1, 1)$, $2 = (0, 1)$, …, $7 = (1, -1)$. Let $i_0$ be the number of the direction $(\operatorname{sign} \Delta x, \operatorname{sign} \Delta y)$ from the target towards the first Drone. Drone $k$ aims for

$$
\mathit{spot}_k = \mathit{target} + 3 \cdot \mathit{dir}\bigl((i_0 + s_k) \bmod 8\bigr), \qquad s = (0, 3, 5)
$$

**Example.** Target on $(10, 10)$, first Drone to the east: $i_0 = 0$. The spots are $(13, 10)$, $(7, 13)$ and $(7, 7)$: the swarm closes in from three sides, 135° and 90° apart.

**Source.** `swarmSpot` in [`src/core/ai.ts`](../src/core/ai.ts).

---

## 7. Building a battle

### 7.1 How many enemies

$$
N = N_{\mathit{probe}} + \max(0,\ \mathit{squad} - 4) + N_{\mathit{extra}}
$$

**Variables.** $N_{\mathit{probe}}$ is 2 for a probe-scout and 3 for a probe-harvester. $\mathit{squad}$ is the number of operatives sent: the fifth one brings one more enemy. $N_{\mathit{extra}}$ comes from the late-game modes (9.4).

**Source.** `districtBattle`, `extraEnemies` in [`src/core/mission.ts`](../src/core/mission.ts).

### 7.2 Which enemies

**What is computed.** The kinds of the $N$ enemies.

**Rule.** Each kind has a threat level from which it appears (threat is the campaign meter of Section 9).

| Kind | HP | AP | Accuracy | Armor | From threat |
| --- | --- | --- | --- | --- | --- |
| Demon | 10 | 10 | 0.40–0.50 | 0 | 0 |
| Hound | 7 | 14 | 0.85 | 0 | 8 |
| Drone (three in a swarm) | 3 | 12 | 0.55 | 0 | 12 |
| Golem | 16 | 8 | 0.40 | 2 | 17 |
| Bomber | 6 | 14 | – | 0 | 22 |
| Weaver | 8 | 10 | 0.50 | 0 | 24 |
| Eye | 8 | 10 | 0.65 | 0 | 27 |
| Wraith | 7 | 12 | 0.60 | 0 | 30 |
| Caster | 8 | 10 | – | 0 | 34 |
| Blinker | 6 | 12 | 0.55 | 0 | 36 |

The first enemy is always a Demon. Each further one is drawn uniformly (recipe 3 of 1.3) from the *pool*: the kinds allowed at the current threat, minus the kinds that have reached their limit (one Golem, one swarm, one each of Wraith, Caster, Blinker and Weaver per battle). Removing exhausted kinds from the pool before drawing keeps the draw uniform over what is still allowed.

**Example.** At threat 30 the pool holds eight kinds. For $N = 4$ the mission seeds 1, 2 and 3 give: Demon, Hound, Golem, Wraith · Demon, Drone swarm, Bomber, Wraith · Demon, Weaver, Demon, Hound.

**Source.** `kindsForThreat`, `enemyMix`, `limitPool`, `ENEMY_KINDS` in [`src/core/enemies.ts`](../src/core/enemies.ts).

### 7.3 Broods and champions

Enemies of a battle belong to a *brood* that gives a trait: Ash +1 damage, Rust +1 armor, Shadow $e = 0.8$ (20 % harder to hit). Ordinary Demons carry the brood in looks only. From threat 40 a mission has a *champion* with probability 0.5. The champion gets

$$
\mathit{HP} = \lceil 1.5 \cdot \mathit{HP}_{\mathit{kind}} \rceil, \qquad e = 1 - 2 \cdot (1 - e_{\mathit{brood}})
$$

and doubled Ash or Rust bonuses.

**Example.** A Golem champion of the Shadow brood: $\mathit{HP} = \lceil 1.5 \cdot 16 \rceil = 24$ and $e = 1 - 2 \cdot 0.2 = 0.6$. Over 4000 mission seeds a champion appeared in 50.75 % of the battles.

**Source.** `applyBroods`, `applyOne` in [`src/core/broods.ts`](../src/core/broods.ts).

### 7.4 Generating the map

**What is computed.** A 20 × 20 battlefield with walls and low obstacles that is different for every mission and always playable.

**Step 1: random relief.** The simplest generator makes every cell a wall with probability $q = 0.08$, then clears 3 × 3 squares for the starting zones. On a 20 × 20 map the expected number of walls is $400 \cdot 0.08 = 32$ before clearing; the average over seeds 1–200 is 30.4. The game uses this generator, on a larger 24 × 24 map, for the battle at the Rift Gate.

Each city district has its own generator on top of the same idea:

| District | Method |
| --- | --- |
| Port | Container rows: segments of 3 cells, each present with probability 0.7, gaps of 1–2. Water along the bottom: its depth is a *bounded random walk*, $\mathit{depth} \leftarrow \operatorname{clamp}(\mathit{depth} + \delta, 1, 3)$ with $\delta$ uniform in $-1, 0, 1$, one step per column. |
| Spires | Columns on a *jittered lattice*: grid points 4 apart, each moved by $-1, 0$ or $+1$ on both axes and kept with probability 0.6; up to ten benches of two cells. |
| Industrial Zone | Four long walls of segments 4–6 cells with gaps 1–2; a pipe (low obstacle) above a wall cell with probability 0.35. |
| Slums | Blocks 2–3 × 2–3 cells placed at random with a free rim of one cell, until walls fill a target share of the map. The target itself is random: uniform between 15 % and 18 %. |

**Step 2: low obstacles.** A second generator (its own stream, see 1.4) visits every cell: next to a wall the cell becomes a low obstacle with probability 0.08, elsewhere with probability 0.04. Cover therefore tends to appear near walls.

**Step 3: accept or reject.** A random map may wall off the enemies. The game runs BFS (4.3) from the landing cell and checks that all the required cells are reached. If not, the map is thrown away and seed + 1 is tried, up to 50 times. Low obstacles get the same test: if they cut the map apart, another set is drawn. This is *rejection sampling*: generate freely, keep only what passes the test.

**Step 4: who lands where.** In a probe mission the squad’s corner is one of four with equal probability; a coin decides whether the enemies start at the other end of the same horizontal edge or of the same vertical edge; the zones are moved by the mirror formula of 2.4.

**Example.** For seed 1 the basic generator on a 20 × 20 map gives 39 walls, which pass the connectivity test at the first attempt, and 23 low obstacles.

**Source.** `makeTestMap` in [`src/core/map.ts`](../src/core/map.ts); `connectedMap`, `districtMap`, `lowObstacles` in [`src/core/mission.ts`](../src/core/mission.ts); [`src/core/district-map.ts`](../src/core/district-map.ts); `missionLanding` in [`src/core/landing.ts`](../src/core/landing.ts).

### 7.5 Reinforcements

A probe mission gets a reinforcement wave of 1 enemy from threat 20 and of 2 enemies from threat 40. This is a *step function* of the threat, the same shape as the ranks in Section 11.

**Source.** `reinforceCount` in [`src/core/mission.ts`](../src/core/mission.ts).

---

## 8. The city map: probes, radar, interception

### 8.1 Time

Time moves in *ticks* of 30 minutes. A day has 48 ticks. The day shown to the player is

$$
\mathit{day} = \lfloor \mathit{minute} / 1440 \rfloor + 1
$$

**Source.** `geoTick`, `geoDay` in [`src/core/geo.ts`](../src/core/geo.ts).

### 8.2 When probes appear

**What is computed.** Whether a new Rift probe appears on this tick.

**Rule.** If fewer than $\mathit{cap}$ probes are on the map (flying or landed; probes that were shot down do not count), a probe appears with probability $p$ (recipe 1 of 1.3). It is a scout with probability 0.7, otherwise a harvester. Its starting cell and its target cell are uniform over the 144 cells of the map.

**Variables.** $p = 0.03$ and $\mathit{cap} = 3$ on “Normal” and “Hard”. On “Easy” both are multiplied by 0.7: $p = 0.021$ and $\mathit{cap} = \operatorname{round}(2.1) = 2$.

**What follows.** One trial per tick with a small probability is a Bernoulli process. The expected number of probes per day is $48 \cdot 0.03 = 1.44$ while the cap is not reached, and the average wait for the next probe is $1/p \approx 33$ ticks, about 17 hours.

**Example.** A simulation of 2000 days on “Normal” gave 1.39 probes per day (a little less than 1.44 because of the cap) and 70.4 % scouts.

**Source.** `geoTick`, `createGeoGame` in [`src/core/geo.ts`](../src/core/geo.ts).

### 8.3 How probes fly

**Rule.** A probe steps one cell towards its target: along $x$ if $\lvert \Delta x \rvert \ge \lvert \Delta y \rvert$, otherwise along $y$. $\Delta x$ is first corrected for the wrap-around: if it is greater than 8, subtract 16; if less than −8, add 16. A scout steps every tick, a harvester every second tick. After landing a scout stays 8 ticks (4 hours) and a harvester 16 ticks (8 hours); that is the player’s window for a mission.

Because every step follows one axis, the flight takes $\lvert \Delta x \rvert + \lvert \Delta y \rvert$ steps: the Manhattan distance, with the wrap.

**Example.** A scout flies from $(14, 1)$ to $(2, 4)$. Directly $\Delta x = -12$; around the back it is $+4$. With $\Delta y = 3$ the flight takes 7 ticks: $(15,1), (0,1), (0,2), (1,2), (1,3), (2,3), (2,4)$.

**Source.** `stepToward`, `PROBE_KINDS` in [`src/core/geo.ts`](../src/core/geo.ts).

### 8.4 Radar

**Rule.** A probe is detected when $d_{\mathit{wrap}}(\mathit{base}, \mathit{probe}) \le R$ (2.2), or when it is within the sensor radius of a hangar that holds an interceptor (radius 2, or 3 with a Sensor Mast).

**Variables.** The base stands on $(8, 4)$. $R = 4$ at the start and 6 after the protocol “Gate Bearing”; a trusted Spires district adds 1 (2 as patron); Radar Rooms add up to 2 more, but never lift the radius above 7. (“Gate Bearing” with the Spires as patron gives 8 without them.)

**Example.** With $R = 4$ the radar covers a 9 × 9 square, 81 of the 144 cells (56 %). With $R = 6$ it covers 13 × 9 = 117 cells (81 %). A probe whose whole route stays outside is never seen, which is why losing it costs less (Section 9).

**Source.** `geoTick` in [`src/core/geo.ts`](../src/core/geo.ts); `radarRange` in [`src/core/research.ts`](../src/core/research.ts); `sensorRadar` in [`src/core/base.ts`](../src/core/base.ts).

### 8.5 Interception and air combat

**The chase.** An interceptor makes 2 steps per tick (3 with an Afterburner) by the same step rule as the probe, so it is at least twice as fast as its prey.

**The fight.** Air combat is played in rounds. Each round the player picks a range, and two independent random events are resolved: the interceptor hits with probability $p_F$ for damage $D_F$, the probe hits with probability $p_P$ for damage $D_P$. Damage is uniform in its interval (recipe 2 of 1.3).

| Range | $p_F$ | $D_F$ | $p_P$ | $D_P$ |
| --- | --- | --- | --- | --- |
| Far | 0.25 | 1 | 0.10 | 1 |
| Medium | 0.45 | 1–2 | 0.30 | 1–2 |
| Close | 0.70 | 2–3 | 0.55 | 1–3 |

An interceptor has 4 HP, a scout 3, a harvester 5. A probe at 0 HP is shot down (even if it hit back in the same round); an interceptor at 0 HP leaves for repair. Pilot skills shift the numbers: Accuracy $p_F + 0.10$, Evasion $p_P - 0.10$ (never below 0.05), Strike $D_F + 1$.

**Example 1.** Close range against a scout (3 HP). The probe falls in the very first round only if the interceptor hits and rolls 3: $0.7 \cdot \tfrac12 = 0.35$.

**Example 2: which range is best?** If the pilot holds one range until the fight ends, the fight is a *Markov chain* whose states are the two HP values, and the probability of winning can be computed exactly.

| Range | Scout: win | Scout: rounds | Harvester: win | Harvester: rounds |
| --- | --- | --- | --- | --- |
| Far | 0.960 | 11.8 | 0.859 | 18.9 |
| Medium | 0.831 | 4.5 | 0.624 | 6.3 |
| Close | 0.900 | 2.0 | 0.756 | 2.8 |

The medium range gives the lowest chance of winning, and the close range beats it on both counts: safer and faster. The far range is the safest of the three but takes several times longer. 100 000 fights played with the game’s own round function gave 0.959, 0.831 and 0.899 against a scout.

**Source.** `interceptRound`, `pilotOdds`, `RANGE_PROFILES`, `chaseTick` in [`src/core/intercept.ts`](../src/core/intercept.ts).

---

## 9. Campaign meters: threat, trust, score

### 9.1 Threat

**What is computed.** One number $T$ from 0 to 100 that says how close the city is to falling. At 100 the campaign is lost.

**Formula.** The game keeps a journal of events. For each new event

$$
T \leftarrow \operatorname{clamp}(T + \delta,\ 0,\ 100)
$$

| Event | $\delta$ |
| --- | --- |
| A day has passed | +2 |
| A detected probe left without a fight | +6 |
| An undetected probe left | +2 |
| A mission was won | −1 |
| A base assault, the Gate or a Seal was lost | +10 |
| The Rift Heart was lost | +20 |

The same number drives other rules: enemy kinds unlock at thresholds (7.2), reinforcements start at 20 and 40 (7.5), and the base is assaulted when $T$ first reaches 60, 75 and 90.

**Example.** Ten quiet days with no probes: $T = 10 \cdot 2 = 20$.

**Source.** `threatDelta`, `campaignTick` in [`src/core/campaign.ts`](../src/core/campaign.ts).

### 9.2 Trust

**What is computed.** Each of the four districts has a trust $t$ from 0 to 100, starting at 100.

**Formula.** $t \leftarrow \operatorname{clamp}(t + \delta, 0, 100)$ with

| Event in the district | $\delta$ |
| --- | --- |
| A detected probe left without a fight | −30 |
| An undetected probe left | −15 |
| A mission was won | +10 |
| An incident was won | +10 (+20 when trust is chosen as the reward) |
| An incident was lost or missed | −15 |

A district at $t \ge 75$ gives its bonus (cheaper recruits, a faster Forge and so on). A district at 0 leaves the alliance.

**Patron.** When one district is chosen as patron, the others lose trust 1.5 times faster, rounded up: $\delta' = -\lceil 1.5 \cdot \lvert \delta \rvert \rceil$. The patron’s discount is doubled: a price percentage $\mathit{pct}$ becomes $100 - 2 \cdot (100 - \mathit{pct})$.

**Example.** With the Spires as patron, a lost incident costs the Slums $\lceil 1.5 \cdot 15 \rceil = 23$ points (trust 77) and the Spires themselves 15 (trust 85). The patron’s 80 % price becomes 60 %, its 75 % becomes 50 %.

**Source.** `trustDelta`, `regionsTick`, `patronDelta`, `bonusPct` in [`src/core/regions.ts`](../src/core/regions.ts).

### 9.3 New Game+: scaling without losing fractions

**What is computed.** On New Game+ tier $n$ every positive change of threat is multiplied by $1.1^n$. Threat is a whole number, and $2 \cdot 1.1 = 2.2$ is not. Rounding each time would lose the 0.2 for ever; floating-point sums would drift.

**Formula.** The game keeps the lost fraction as an integer *carry* $r$, measured in units of $1/100^n$:

$$
\mathit{num} = \delta \cdot 110^n + r, \qquad \delta' = \left\lfloor \frac{\mathit{num}}{100^n} \right\rfloor, \qquad r \leftarrow \mathit{num} \bmod 100^n
$$

**Example.** Tier 1, five days in a row with $\delta = 2$:

| Day | $\mathit{num}$ | $\delta'$ | new $r$ |
| --- | --- | --- | --- |
| 1 | 220 | 2 | 20 |
| 2 | 240 | 2 | 40 |
| 3 | 260 | 2 | 60 |
| 4 | 280 | 2 | 80 |
| 5 | 300 | 3 | 0 |

The total is 11, which is exactly $5 \cdot 2 \cdot 1.1$. Nothing was lost and no fraction was ever stored. The same trick (keep the remainder, add it next time) is how Bresenham’s line works in 2.3.

**Source.** `ngThreatDelta` in [`src/core/campaign.ts`](../src/core/campaign.ts).

### 9.4 Late-game pressure

| Mode | Extra enemies in every battle |
| --- | --- |
| New Game+ tier $n$ | $\max(0,\ n - 1)$ |
| Hold the City, $d$ days held | $\min\bigl(5,\ \lfloor d / 5 \rfloor\bigr)$ |

**Example.** On day 12 of Hold the City: $\lfloor 12 / 5 \rfloor = 2$ extra enemies; from day 25 on the cap of 5 applies.

**Source.** `ngEnemies`, `holdEnemies` in [`src/core/campaign.ts`](../src/core/campaign.ts).

### 9.5 Incidents

**Rule.** At every day boundary the game hashes the text `seed:incident:day` (FNV-1a, 1.4) into a seed for a fresh generator and makes the draws in a fixed order: an incident happens with probability 0.5; its district, its cell and its type are uniform picks; with probability 0.25 a second incident appears in another district (only when no incident is active). Only districts still in the alliance can be picked, and rarer incident types join the list as the threat grows.

Hashing the day into the seed means that the random draws of day 20 do not depend on the draws of days 1–19: no generator state has to be carried. The outcome still depends on the campaign through the list of districts and incident types.

**Example.** With all four districts in the alliance and the four basic incident types, over 200 campaign seeds × 50 days an incident appeared on 49.95 % of the days, and 24.6 % of them came as a pair.

**Source.** `rollIncident` in [`src/core/incidents.ts`](../src/core/incidents.ts).

### 9.6 Score

$$
S = \operatorname{round}\bigl(100 \cdot \mathit{probes} + 150 \cdot \mathit{missions} + 50 \cdot \mathit{operatives} + 0.25 \cdot \mathit{credits}\bigr)
$$

**Variables.** Probes shot down in the air, missions won, operatives alive at the end, credits left. A *weighted sum*: the weights say what the designers value (an operative is worth 200 credits).

**Example.** After ten quiet days on “Normal”: 6 operatives and 1050 credits give $300 + 262.5 = 562.5$, rounded to 563.

**Source.** `campaignScore` in [`src/core/campaign.ts`](../src/core/campaign.ts).

---

## 10. Economy

### 10.1 Difficulty as multipliers

A difficulty level works mainly through four multipliers.

| Level | Probes $m_p$ | Operative HP $m_h$ | Money $m_e$ | Science prices $m_s$ |
| --- | --- | --- | --- | --- |
| “Easy” | 0.7 | 1.2 | 1.2 | 0.5 |
| “Normal” | 1.0 | 1.0 | 1.0 | 1.0 |
| “Hard” | 1.0 | 0.9 | 0.9 | 0.9 |

A few rules also read the level directly. On “Easy” and “Normal” an enemy flanks only to a cell that has cover of its own; on “Hard” it has no such limit. Some story battles field more enemies on a higher level.

**Source.** `DIFFICULTY_MULTIPLIERS` in [`src/core/campaign.ts`](../src/core/campaign.ts); `flankCoverFor`, `RITUAL_EXTRA` in [`src/core/mission.ts`](../src/core/mission.ts); `HEART_ESCORT` in [`src/core/assault.ts`](../src/core/assault.ts).

### 10.2 The daily subsidy

**Formula.**

$$
\mathit{subsidy} = \operatorname{round}\left(75 \cdot m_e \cdot \frac{\Sigma t}{400} \cdot \frac{a}{100}\right)
$$

**Variables.** $\Sigma t$ is the sum of the trust of the four districts (at most 400; a district that left counts as 0). $a$ is 125 with the Curator as ally and 100 otherwise.

**Examples.**

- “Normal”, full trust: 75 credits a day.
- “Hard”, full trust: $75 \cdot 0.9 = 67.5$, rounded to 68.
- “Normal”, trust has fallen to 310: $75 \cdot 310 / 400 = 58.125$, so 58. Losing trust is losing income.
- The same with the Curator: $58.125 \cdot 1.25 = 72.66$, so 73.

**Source.** `dailyAllowance`, `economyTick` in [`src/core/economy.ts`](../src/core/economy.ts).

### 10.3 Prices: whole percentages, one rounding

**Formula.** The price of hiring an operative:

$$
\mathit{price} = \operatorname{round}\left(\frac{100 \cdot m_e \cdot s \cdot (100 - c)}{100 \cdot 100}\right)
$$

**Variables.** $s$ is the Slums bonus as a percentage (80, or 60 as patron, or 100 without the bonus); $c$ is the Barracks discount in percent (10 per level, at most 30).

**Why it is written this way.** Discounts are kept as whole percentages, multiplied together as integers, and the result is rounded *once*, at the end. Two things are avoided: binary fractions (in a computer $0.1 + 0.2$ is not exactly $0.3$), and chains of roundings, where each step may shift the price by a credit.

**Examples.**

| Situation | Calculation | Price |
| --- | --- | --- |
| “Normal” | $100$ | 100 |
| “Normal”, Slums bonus | $100 \cdot 0.8$ | 80 |
| “Normal”, Slums bonus, Barracks II | $100 \cdot 0.8 \cdot 0.8$ | 64 |
| “Hard”, Slums bonus, Barracks II | $90 \cdot 0.8 \cdot 0.8 = 57.6$ | 58 |

Forge items follow the same pattern with $m_s$ and the Port bonus: an item with base price 150 costs $150 \cdot 0.8 = 120$ on “Normal” with a trusted Port and $150 \cdot 0.9 \cdot 0.8 = 108$ on “Hard”.

**Source.** `hirePrice` in [`src/core/economy.ts`](../src/core/economy.ts); `sciencePrice`, `forgePrice` in [`src/core/campaign.ts`](../src/core/campaign.ts).

### 10.4 Income from victories

All rewards are a base value times $m_e$, rounded.

| Reward | Base | “Easy” | “Normal” | “Hard” |
| --- | --- | --- | --- | --- |
| Mission at a scout | 110 | 132 | 110 | 99 |
| Mission at a harvester | 170 | 204 | 170 | 153 |
| Incident won | 140 | 168 | 140 | 126 |
| Scout shot down in the air | 125 | 150 | 125 | 113 |

**Source.** `missionBonus`, `incidentBonus`, `creditShotDownBonus` in [`src/core/economy.ts`](../src/core/economy.ts).

---

## 11. Progression and timers

### 11.1 Ranks are step functions

**Formula.** With thresholds $\theta_0 \lt \theta_1 \lt \dots$ the rank is the number of the highest threshold reached:

$$
\mathit{rank}(x) = \max \lbrace r : x \ge \theta_r \rbrace
$$

| Who | Experience $x$ | Thresholds | What a rank gives |
| --- | --- | --- | --- |
| Operative | 1 per mission survived + 1 per kill (a Firing Range at the base adds 1 or 2 per mission) | 0, 2, 5, 9 | +1 HP and +0.03 accuracy |
| Pilot | probes shot down (plus experience from mentoring) | 0, 3, 8, 15 | a skill to choose |
| Technomancer | protocols completed | 0, 2, 5 | level 1, 2, 3 |

**Example.** An operative who survives a mission with two kills gets 3 experience and becomes a Fighter (rank 1): accuracy 0.63, HP 11. A Veteran (rank 3) has accuracy $0.60 + 3 \cdot 0.03 = 0.69$ and HP 13. The gaps between thresholds grow (2, 3, 4), so every next rank takes longer.

**Source.** `rankOf`, `applyRankBonus`, `settleCareer` in [`src/core/career.ts`](../src/core/career.ts); `pilotRank` in [`src/core/intercept.ts`](../src/core/intercept.ts); `scientistLevel` in [`src/core/research.ts`](../src/core/research.ts).

### 11.2 Time in the infirmary

**Formula.**

$$
\mathit{ticks} = \max\left(1,\ \left\lceil \frac{2 \cdot (\mathit{HP}_{\max} - \mathit{HP}) \cdot h}{100} \right\rceil\right)
$$

**Variables.** A wounded operative heals 1 HP per 2 ticks (one hour). $h$ is the percentage of healing time left by the Infirmary rooms: 100 without one, 75 at level I, 50 at level II, multiplied by 0.9 if the Infirmary stands next to the Barracks, never below 25.

**Example.** An operative returns with 4 of 10 HP: 6 HP to heal.

| Base | $h$ | Calculation | Ticks |
| --- | --- | --- | --- |
| No Infirmary | 100 | $12$ | 12 (6 hours) |
| Infirmary I | 75 | $9$ | 9 |
| Infirmary I next to the Barracks | 67.5 | $\lceil 8.1 \rceil$ | 9 |
| The fastest possible | 25 | $3$ | 3 |

The third row shows the effect of rounding up: a 10 % bonus that is too small to save a whole tick saves nothing.

**Source.** `applyMissionResult` in [`src/core/squad.ts`](../src/core/squad.ts); `healPct` in [`src/core/base.ts`](../src/core/base.ts).

### 11.3 Research: sharing points fairly

**What is computed.** How the daily research points are split between the protocols being studied.

**Rule.** Each technomancer gives 1 point a day; a Researcher gives as many points as their level. The points go into a pool, and the pool is dealt out *round-robin*: one point to each active protocol in turn, in the order the protocols were started, until the pool is empty. A protocol is finished when it has collected its cost in points.

**Example.** The staff is a level-2 Researcher and two others: $2 + 1 + 1 = 4$ points a day. Two protocols are active: “Composite Armor” (14 points) and “Cybernetic Eye” (23 points).

| Day | Armor | Eye | Note |
| --- | --- | --- | --- |
| 1–6 | +2 a day → 12 | +2 a day → 12 | points are shared |
| 7 | 14, done | 14 | |
| 8–9 | | 18, 22 | all 4 points go to one protocol |
| 10 | | 23, done | 3 points stay in the pool |

**Source.** `researchTick`, `distributePool`, `scientistPoints` in [`src/core/research.ts`](../src/core/research.ts).

### 11.4 Production time in the Forge

**Formula.**

$$
\begin{aligned}
\mathit{cut} &= \min\bigl(70,\ 20 \cdot B + 10 \cdot B_{\mathit{near}} + 10 \cdot M\bigr) \\
t_1 &= \max\left(1,\ \left\lceil \frac{T \cdot (100 - \mathit{cut})}{100} \right\rceil\right) \\
t_2 &= \max\left(1,\ \left\lceil \frac{t_1 \cdot 75}{100} \right\rceil\right) \quad \text{with the Industrial Zone bonus, otherwise } t_2 = t_1
\end{aligned}
$$

**Variables.** $T$ is the item’s production time in ticks; $B$ is the sum of the levels of the Boiler Rooms; $B_{\mathit{near}}$ is the number of Boiler Rooms standing next to the Forge; $M$ is the level of the best Mechanic. Bonuses of the same kind *add up* and are capped at 70 %; the district bonus is a separate factor that *multiplies*.

**Example.** An item that takes 16 ticks.

| Base | $\mathit{cut}$ | Ticks |
| --- | --- | --- |
| Boiler Room II, not next to the Forge | 40 | $\lceil 9.6 \rceil = 10$ |
| Boiler Room II next to the Forge | 50 | 8 |
| The same, plus the Industrial Zone bonus | 50, then × 0.75 | 6 |

**Source.** `forgeTicks` in [`src/core/base.ts`](../src/core/base.ts).

---

## 12. Presentation math

Nothing in this section changes the outcome of the game. These formulas only decide how a result is shown, and they also avoid `Math.random` so that the picture does not flicker between frames.

### 12.1 Easing

**Formula.** An interceptor icon flies along its route with progress

$$
\mathit{ease}(k) = 3k^2 - 2k^3, \qquad 0 \le k \le 1
$$

**Variables.** $k$ is the share of the animation time that has passed. The polynomial (known as *smoothstep*) starts at 0, ends at 1 and has zero slope at both ends, so the icon starts and stops softly.

**Example.** $\mathit{ease}(0.25) = 0.156$, $\mathit{ease}(0.5) = 0.5$, $\mathit{ease}(0.75) = 0.844$.

**Source.** `geoEase` in [`src/core/render-core.ts`](../src/core/render-core.ts).

### 12.2 A walking unit: speed profile

**What is computed.** Where a unit is drawn at time $t \in [0, 1]$ of its walk along a path of $n$ cells. It should speed up on the first cell, cruise, and slow down on the last cell, and the whole walk must still take exactly the planned time.

**Formulas.** Let $r = \min(1, n/2)$ be the length of each ramp in cells, $v$ the cruise speed (cells per unit of time), and $s = 0.35$ the share of the cruise speed at the very start and end. On a ramp the speed grows linearly from $sv$ to $v$, so its average is $\tfrac{(1 + s)v}{2}$ and the ramp lasts $t_a = \dfrac{2r}{(1 + s)v}$. The total time must be 1:

$$
2 t_a + \frac{n - 2r}{v} = 1 \quad \Longrightarrow \quad v = n - 2r + \frac{4r}{1 + s}
$$

**Example.** A path of $n = 4$ cells: $r = 1$, $v = 2 + 4 / 1.35 = 4.96$, $t_a = 0.30$. A quarter of the time into the walk the unit has covered 19.3 % of the path (still accelerating); at half time exactly 50 %.

**Source.** `movePathT` in [`src/core/render-core.ts`](../src/core/render-core.ts).

### 12.3 Bobbing and shaking

**Walk bob.** A walking figure rises and falls by up to 2 pixels:

$$
\mathit{bob} = \operatorname{round}\Bigl(2 \cdot \bigl(\tfrac12 - \tfrac12 \cos \tfrac{2\pi(\tau - 22.5)}{90}\bigr) \cdot \operatorname{clamp}\bigl(\min(4k,\ 4(1 - k)),\ 0,\ 1\bigr)\Bigr)
$$

$\tau$ is the walking time in milliseconds (one cell takes 90 ms), $k$ the progress along the path. The first factor is a cosine wave shifted to stay between 0 and 1; the second is an *envelope* that fades the motion in over the first quarter of the path and out over the last.

**Screen shake.** After a hit the whole picture is shifted by

$$
(\mathit{dx}, \mathit{dy}) = \bigl(\operatorname{round}(A(1 - f)\sin 4\pi f),\ \operatorname{round}(A(1 - f)\cos 4\pi f)\bigr)
$$

where $f$ runs from 0 to 1 during the flash and $A$ is 2 pixels (more for an explosion): two turns of a circle whose radius shrinks to zero.

**Source.** `walkBob`, `shakeOffset` in [`src/core/render-core.ts`](../src/core/render-core.ts).

### 12.4 Angles

**Formulas.** The interceptor icon is turned by its heading; a shooter is drawn with one of nine weapon poses:

$$
\mathit{heading} = \operatorname{atan2}(\Delta x,\ -\Delta y), \qquad \mathit{pose} = \operatorname{round}\left(\frac{\operatorname{atan2}(y_{\mathit{from}} - y_{\mathit{to}},\ \lvert x_{\mathit{to}} - x_{\mathit{from}} \rvert)}{\pi / 8}\right)
$$

**Variables.** $\operatorname{atan2}(a, b)$ is the angle of the point $(b, a)$. The arguments of the heading are swapped and negated on purpose: the icon is drawn nose-up and the screen’s $y$ axis points down, so 0 must mean “up” and the angle must grow clockwise. The pose is the elevation of the target in steps of 22.5°, from −4 (straight down) to 4 (straight up); the absolute value folds left and right together because the left poses are mirror images of the right ones.

**Example.** For a shooter on $(0, 0)$: a target on $(4, 0)$ gives pose 0; on $(4, -4)$, 45° up, pose 2; on $(-4, -2)$, 26.6° up, pose 1; on $(0, 5)$ pose −4.

**Source.** `geoHeading` in [`src/core/render-core.ts`](../src/core/render-core.ts); `aimStep` in [`src/unit-aim.ts`](../src/unit-aim.ts).

### 12.5 Decoration without a generator

**What is computed.** Small variations that should look random but must be the same on every frame: the shade of a floor tile, the direction of an explosion particle.

**Formula.** A hash of the cell’s coordinates. After every line the value is cut to a signed 32-bit integer (JavaScript’s `| 0`):

$$
\begin{aligned}
h &\leftarrow 374761393 \cdot x + 668265263 \cdot y \\
h &\leftarrow h \oplus (h \gg 13) \\
h &\leftarrow h \cdot 1274126177 \\
h &\leftarrow h \oplus (h \gg 16)
\end{aligned}
$$

A particle number $i$ of an explosion takes its direction from such a hash, $\mathit{angle} = (h \bmod 360)^\circ$, and its distance from the centre grows as $1 - (1 - t)^2$: fast at first, then slowing down (*ease-out*).

**Example.** $\mathit{cellHash}(3, 4) = 536\thinspace 746\thinspace 366$ on every frame, on every computer.

**A detail for those who reimplement it.** The third line multiplies two large numbers in JavaScript’s ordinary floating-point arithmetic, where a product above $2^{53}$ loses its lowest bits before it is cut to 32 bits. Exact 32-bit multiplication (as in 1.2, where the code uses `Math.imul`) gives $536\thinspace 746\thinspace 374$ for the same cell. For decoration this does not matter, as long as everybody computes it the same way, and floating-point multiplication is standardized.

**Source.** `cellHash`, `boomParticleOffset` in [`src/core/render-core.ts`](../src/core/render-core.ts).

---

## Appendix A. File map

| File | What it holds |
| --- | --- |
| [`src/core/combat.ts`](../src/core/combat.ts) | The generator, distances, Bresenham’s line, sight, cover, hit chance, damage, grenades |
| [`src/core/map.ts`](../src/core/map.ts) | A\*, reachable cells, fog of war, the basic map generator |
| [`src/core/weapons.ts`](../src/core/weapons.ts) | Weapon tables |
| [`src/core/ai.ts`](../src/core/ai.ts), [`src/core/ai-utils.ts`](../src/core/ai-utils.ts) | Decision rules of the enemies; shared helpers |
| [`src/core/ai-bot.ts`](../src/core/ai-bot.ts) | The “Auto” mode that leads the player’s squad |
| [`src/core/enemies.ts`](../src/core/enemies.ts), [`src/core/broods.ts`](../src/core/broods.ts) | Enemy kinds, line-ups, broods, champions |
| [`src/core/mission.ts`](../src/core/mission.ts), [`src/core/district-map.ts`](../src/core/district-map.ts), [`src/core/landing.ts`](../src/core/landing.ts), [`src/core/assault.ts`](../src/core/assault.ts) | Building a battle: seeds, maps, landing zones; the Rift Gate battle |
| [`src/core/geo.ts`](../src/core/geo.ts) | The city map: time, probes, radar |
| [`src/core/intercept.ts`](../src/core/intercept.ts) | Interceptors, pilots, air combat |
| [`src/core/campaign.ts`](../src/core/campaign.ts), [`src/core/regions.ts`](../src/core/regions.ts), [`src/core/incidents.ts`](../src/core/incidents.ts) | Threat, difficulty, New Game+, score; trust; incidents |
| [`src/core/economy.ts`](../src/core/economy.ts) | Subsidy, prices, rewards |
| [`src/core/career.ts`](../src/core/career.ts), [`src/core/squad.ts`](../src/core/squad.ts) | Ranks, experience, the infirmary |
| [`src/core/research.ts`](../src/core/research.ts), [`src/core/base.ts`](../src/core/base.ts) | Research points, base rooms and their bonuses |
| [`src/core/render-core.ts`](../src/core/render-core.ts), [`src/unit-aim.ts`](../src/unit-aim.ts) | Animation timing, angles, decoration hashes |

## Appendix B. How the examples were checked

Every number in an **Example** was obtained by calling the function named under **Source** on the stated input, at the commit of game version 1.14.0. Three kinds of numbers appear:

- **Exact values** (a hit chance, a price, a path, a seed) are the function’s return value.
- **Simulated frequencies** (“over 4000 seeds”, “200 000 attacks”) come from calling the game’s function in a loop with a seeded generator. They are estimates: with $N$ trials a frequency near $p$ wobbles by about $\sqrt{p(1 - p)/N}$, which is 0.001 for $N = 200\thinspace 000$ and $p = 0.5$.
- **Derived values** (expected damage in 5.4, the air-combat table in 8.5) are computed from the game’s tables by the formula shown and then compared with a simulation.

The constants of the game are tuned from time to time. When a number here disagrees with the code, the code is right.
