# What earns a place in the field guide

A colourful name and a complicated tree say little about whether a creature can walk. The judge measures the movement of its joints, the support it finds on the terrain, its repeated forward progress and its finish. The same simulator powers the published replay.

## The three floors

| Open slots | Points | Total segments | Driven hinges with measured swing | Secondary rhythms | Supporting limbs | Advancing half-seconds | Power / summed torque |
| --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| Starter, e004–e013 | 1 | 3 to course limit | 2 with ≥200 mrad | 1 | 2 | 4 | 45 W / 18,000 mN·m |
| Standard, e014–e023 | 3 | 4 to course limit | 3 with ≥300 mrad | 2 | 2 | 6 | 36 W / 21,000 mN·m |
| Showcase, e025–e033 | 6 | 4 to course limit | 3 with ≥400 mrad | 3 | 3 | 20 | 30 W / 24,000 mN·m |
| Showcase biped, e024 | 6 | 3–4 | 2 with ≥400 mrad | 2 | Exactly 2 | 22 | 30 W / 24,000 mN·m |

All driven hinges counted toward the floor need a fundamental amplitude of at least 300 mrad. A counted secondary rhythm has at least 80 mrad of second-harmonic amplitude on a hinge that meets the measured swing floor. At least two of those swinging driven hinges have a circular phase separation of 900 mrad, using a 6283 mrad period. A counted swing is the observed maximum minus minimum relative angle over the run. Each supporting limb needs three end-of-tick ground contacts in one half-second window in each half of the run. The biped may touch with at most two limbs at any time over its entire run. Only children count as feet. In addition to the totals above, starter, standard, showcase and showcase biped need at least 1, 2, 5 and 6 advancing windows respectively in each half.

The showcase seed is a five-segment quadruped with four driven hinges, three secondary rhythms and three supporting limbs as its minimum. Its shorter fifteen-second showcase demonstration requires eight advancing intervals.

The base branch records e001, Tidepool Inchworm, in its [historical list](../desk/legacy.json). On Flat Beach it travels 6,718 mm in 600 ticks, clearing its assigned 6,000 mm finish and falling 1,282 mm short of the 8,000 mm open starter finish. The dune and quarry seeds clear their corresponding open starter targets. The list documents the earlier acceptance. The judge checks every genome against its own base item and includes historical designs in originality comparisons.

## The finish lines

Distances are metres. Starter runs last the number of seconds shown. Every standard and showcase assignment gets 20 seconds. All courses cap each hinge at 6000 mN·m and each body at 12 kg.

| Habitat | Max segments | Starter / seconds | Standard | Showcase |
| --- | ---: | --- | ---: | --- |
| Flat Beach | 6 | 8 / 10 | 13.5 | 16 biped, 19.5 endurance |
| Rolling Dunes | 6 | 8.5 / 12 | 13 | 18 |
| Stone Steps | 7 | 6 / 15 | 10 | 14.5 |
| Driftwood Logs | 7 | 6.5 / 15 | 10.5 | 15 |
| Tidal Gaps | 6 | 6 / 15 | 10 | 14.5 |
| Low Cavern | 6 | 7 / 15 | 11.5 | 15.5 |
| Steep Ridge | 7 | 5.5 / 15 | 9 | 13 |
| Crater Basins | 7 | 6.5 / 15 | 10.5 | — |
| Broken Causeway | 8 | 7 / 18 | 11.5 | 16.5 |
| Summit Gauntlet | 8 | 8 / 20 | 13 | 19 |

Tidal Gaps and Broken Causeway additionally require the rearmost edge to reach the target coordinate less 250 mm. This puts the entire body beyond the early gaps, including the two required in the standard tidal slot and three in showcase. Low Cavern has 280, 240 and 210 mm of headroom by tier. The biped has a four-segment maximum.

## A worked example and a rejection

Tidepool Inchworm has two equal-length 141 mm legs and a pair of phases separated by 3142 mrad. Its feet trade contact as its spine advances. Each of its two motors contributes a secondary rhythm. Inspect the seed at `#e001` and compare its frame-stepped swing with the distance trace.

A plausible shortcut is to set every joint's phase to zero and increase the torque. That produces zero phase separation against a 900 mrad minimum. Merely writing more joints also fails when they have too little measured angular travel. A launch bounce can move the centre forward but will still miss the interval or finish-line requirements.

Across the merged inventory, the judge compares the powered tree, the size and rest pose of corresponding branches, changes in controller parameters and the sampled path on shared terrain. Exact genome copies, small edits and close bodies that reproduce a neighbour's course trajectory fail. [Exact distances and symmetry rules](FORMAT.md)

Choose a replay tick that shows the landing, hinge sweep or change in travel you want a visitor to see. Each tier uses the same three measured forms. For a working example on Tidepool Inchworm, the first hinge swings through 1878 mrad from spawn through tick 30. Entering 1877 fails by one milliradian. The judge reads the selected values during the assigned replay, bounded at 1200 ticks with at most seven child hinges. [Exact field-note forms and seed examples](FORMAT.md#writing-the-field-note)

## Try the design

```sh
node tools/desk-check/local.mjs creatures/e004.json
```

Use the assigned path. The result reports the measured quantity and its threshold when a floor fails. Start with phase and foot placement, then change the geometry so its stride has a distinct signature. Test the full course after each promising short run. A successful genome must carry its own body through the finish.
