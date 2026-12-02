# Genome format

Write one regular UTF-8 file at the open item's `creatures/e###.json` path. IDs e001–e003 are reserved seed slots. A submission uses at most 16,384 bytes including whitespace. The PR title is its ID. The trusted base supplies the course, slot limits, simulation and inventory. [Quality floor](QUALITY.md)

## The record

Every number in a genome is a finite integer. The parser accepts one JSON object, rejects repeated or unknown fields, rejects a byte order mark and NUL, and caps nesting at five containers. The keys `constructor`, `prototype` and `__proto__` are forbidden.

| Field | Meaning |
| --- | --- |
| `id`, `course` | Exact slot ID and lowercase course slug from the base item. |
| `title` | 3–48 ASCII characters. Start with a letter or digit. Letters, digits, space, comma, period, apostrophe, hyphen and parentheses are allowed. Trim surrounding spaces. |
| `description` | 24–240 characters using the same alphabet. Describe a visible feature of its gait. |
| `parent_id` | Optional. Use null or a different currently merged creature ID. Published descendants retain their parent reference if the desk archives that parent. |
| `body.root` | The first endpoint is `x` from −399 to 399 mm and `y` from −100 to 599 mm. The initial `angle_mrad` is −3142 to 3142 counterclockwise from horizontal. |
| All segments | `length` 40–260 mm, `radius` 8–40 mm and `density` 50–200 kg/m². Mass is density times capsule area measured in metres, `2rL + πr²`. Total mass at most 12 kg. |
| `body.limbs` | Each child starts at its parent's `attach` position, 0–1000 thousandths of the way along the bar. Root has index 0. A child's `parent` is a nonnegative index smaller than its own. One child per driven hinge. Count the root when checking the segment budget. |
| Child joint | `rest_angle_mrad`, `min_angle_mrad` and `max_angle_mrad` each range from −3142 to 3142 relative to the parent. Allow at least 300 mrad between the limits. Rest and controller offset must both lie inside them. |
| Child actuator | `max_torque` 100–6000 mN·m. The item caps the sum across joints. |
| `controller.base_freq_mhz` | 450–4000 millihertz. All joints share the clock. |
| `controller.joints` | One object per child in child order. `amp_mrad` 0–1600 and `phase_mrad` −6283 to 6283 describe the fundamental. `offset_mrad` −3142 to 3142 is the centre angle. |
| Second harmonic | `harm2_amp_mrad` 0–800 and `harm2_phase_mrad` −6283 to 6283 describe a pulse at twice the fundamental frequency. |
| Contact feedback | `ground_gain` −500 to 500 mrad shifts that joint's target when its segment touched the ground in the previous substep. |

## Writing the field note

Choose one thing visitors can look for in your replay. Write one of the three measured observations below in the existing plain-text `description` field. The examples use Tidepool Inchworm on its recorded course. Each works on that specimen with only its description replaced.

| What to watch | Working description |
| --- | --- |
| Opening stride | `Through tick 3, 0 limbs touch the ground. First limb contact occurs at tick 4.` |
| Range of one hinge | `Through tick 30, hinge 1 swings through 1878 mrad.` |
| Progress toward the finish | `At tick 30, the body reaches 160 mm from spawn. At the finish it reaches 6718 mm.` |

Choose your own tick and, for swing, your own hinge. Replace the numbers with your measurements. Keep the spelling, spaces and punctuation shown. Use ordinary decimal integers without leading zeroes. For exactly one contacting child write `1 limb touches`. For every other count write `N limbs touch`.

- **Contact** counts distinct child segments touching ground during any solver pass from spawn through the selected tick, inclusive. The first-contact tick is the first completed tick containing any such contact over the entire run. The root and cavern roof do not count. This form can describe an airborne opening even when every limb later lands.
- **Swing** is the range of a child’s angle relative to its parent from spawn through the selected tick, sampled at completed ticks and rounded to the nearest milliradian. Hinge 1 drives the first child in the array.
- **Travel** uses the signed horizontal displacement of the centre of mass from spawn, rounded down to millimetres at both readings. A negative value means the body is behind its start.

Use ticks 1 through the assigned finish for contact and swing. Select a tick before the finish for travel. To measure a new design locally, enter an estimate in the chosen form and run `node tools/desk-check/local.mjs creatures/e004.json` with your slot ID. Once the movement floors pass, a mismatch prints the measured sentence for that selection. Rerun after updating the note. For example, changing the example hinge range to 1877 gives a correction to 1878. The exhibit displays the sentence composed from the verified readings. The three original specimens retain their signed-off prose under “Original field note.”

## Spawn and replay

Every capsule endpoint starts strictly between −400 and 400 mm in x, above ground plus its radius and 5 mm, and below ground plus 600 mm. In a cavern the top of each endpoint cap must clear the roof. Non-parent/child capsules must have disjoint interiors at spawn, allowing a numerical tolerance of one nanometre.

The engine uses metres, kilograms, radians and seconds internally. Each tick is 1/60 s. Each tick has four equal substeps. The commanded angle combines the offset, sinusoid, second harmonic and binary contact feedback. Clamp the target to the joint limits. The proportional gain is 9 and the derivative gain 0.35. Torques are bounded per joint, then scaled together until the conservative sum of absolute motor powers fits the slot cap. Motor work integrates the absolute relative angular speed during each motor impulse. The catalogue’s peak-power statistic records the largest conservative power bound applied by this calculation.

The engine range-reduces angles and evaluates fixed sine and cosine polynomials with binary64 arithmetic. This pins controller and pose evaluation across runtimes. Gravity acts on every segment. Three ordered pin, angular-stop and contact passes per substep transfer impulses between bodies and terrain. Normal contact has a capped penetration correction and Coulomb-limited tangential impulse. Contacts use both capsule ends and the midpoint. Ground profiles interpolate equally spaced millimetre heights. Profiles repeat with their listed rise. A course with a repeat count ends on a level terrace. Stone Steps has six 80 mm risers, Rolling Dunes has twelve dune crests and Summit Gauntlet reaches a plateau after fourteen ridge sequences. Null spans open pits and negative x extends the level approach. Cavern ceilings are absolute heights. Initial overlap rejection applies to non-adjacent bars. During locomotion, bars are on separate planar layers and can pass one another.

The solver caps each pin impulse component and each normal impulse at 2 N·s, limits angular-stop impulses to 1 N·m·s, and clamps segment speed to 12 m/s and spin to 20 rad/s. Non-finite state or any capsule bottom below −2000 mm ends the run. At each completed tick, a pin separated by more than 40 mm, a hinge overshooting its stop by more than 600 mrad, or a spine centre more than 30 mm under solid terrain also ends the run. All segments start at rest.

Compute horizontal displacement of the mass-weighted centre between spawn and the final tick. Round down to millimetres. It must reach `target_mm`. Where `min_tail_x` is set, the rearmost capsule boundary at the finish must reach that absolute x. Gap slots thereby require the whole body to finish beyond the specified channels. The upper limit on contacting limbs counts every child that ever touched the ground, including brief contact during a solver pass. The minimum support count requires repeated contact in both halves of the replay. Every 30 ticks, round displacement and absolute centre height to the nearest 50 mm. Count intervals whose sampled displacement increased, including the first interval from zero. Split the completed 30-tick windows in two, assigning the middle window to the second half for an odd count. In each half at least `ceil(min_advances / 4)` intervals must advance. Each limb counted toward `min_feet` must record at least three contact ticks within one window in each half. A contact tick means the limb touched ground during the tick’s last substep. Contact ticks within the window may be separated. Ceiling contact does not count. The viewer’s “limbs touched ground” statistic reports the any-contact count.

A driven hinge counts for activity, phase spread and secondary rhythm only if it reaches both 300 mrad of fundamental amplitude and the tier’s observed swing. Swing is the range of relative angle measured from spawn and at tick boundaries. Item thresholds for rhythm, support and advancing intervals all apply. [Tier numbers](QUALITY.md)

## Originality

The catalogue comparison ignores descriptive metadata and spawn translation. Each child retains its full actuator and subtree. Sorting sibling subtrees by their recursively encoded keys removes index relabelling and JSON field order. Equal keys on any course fail. A reflection can change a forward run from rest and is evaluated as a different physical input, whereas shifting every actuator's master clock by a shared phase offset (`phase_mrad + Δ`, `harm2_phase_mrad + 2Δ` modulo 6,283) preserves the body and relative gait coordination and is rejected as a copy.

For similar bodies, pair the roots and match their branches one to one. Each matched limb must have its parent paired with the other limb’s parent. A close shape has length and radius differences ≤20 mm, attachment differences ≤200 thousandths and rest-angle differences ≤500 mrad on every paired segment. When several siblings fit, the judge considers alternative pairings. An eight-segment body has at most seven limbs, giving at most 5,040 complete limb permutations per search.

On any course, one close-shape pairing is enough to reject if it has at most two changed scalars or if every change falls within its small-edit tolerance. The same rule also applies when the smaller body embeds as a parent-preserving subtree inside a larger body (blocking added passive/decorative limbs), when comparing core anatomy and drive parameters excluding joint stop, torque and density fields (`min_angle_mrad`, `max_angle_mrad`, `max_torque`, `density`), and under any uniform global clock phase shift (`phase_mrad + Δ`, `harm2_phase_mrad + 2Δ` modulo 6,283). The tolerances are 130 mrad for root angle, 8 mm for length, 3 mm for radius, 12 for density, 120 mHz for frequency, 50 thousandths for attachment, 130 mrad for each joint limit and rest angle, 300 mN·m for torque, 120/160/130 mrad for fundamental amplitude/phase/offset, 100/160 mrad for harmonic amplitude/phase and 80 mrad for feedback. Phase comparisons wrap modulo 6,283 mrad (one full cycle), and phases on near-zero amplitudes (< 20 mrad) canonicalize to 0. The diagnostic identifies fields by their indices in the submitted genome. On the same course, a close shape (or embedded subtree) also fails when every shared half-second sample is within 100 mm in both x and y of its peer.

## Complete example

The following record is the Tidepool Inchworm seed. It travels 6,718 mm. Its reserved seed assignment asks for 6,000 mm, and the open Flat Beach starter asks for 8,000 mm. Choose an open slot and develop a different gait.

```json
{
  "id": "e001",
  "course": "flat-beach",
  "title": "Tidepool Inchworm",
  "parent_id": null,
  "description": "Equal-length legs swing half a cycle apart. Alternating strokes carry the long spine over the level sand.",
  "body": {
    "root": {
      "x": -130,
      "y": 147,
      "angle_mrad": 0,
      "length": 260,
      "radius": 14,
      "density": 74
    },
    "limbs": [
      {
        "parent": 0,
        "attach": 0,
        "length": 141,
        "radius": 13,
        "density": 141,
        "rest_angle_mrad": -2137,
        "min_angle_mrad": -3100,
        "max_angle_mrad": -160,
        "max_torque": 2554
      },
      {
        "parent": 0,
        "attach": 1000,
        "length": 141,
        "radius": 13,
        "density": 141,
        "rest_angle_mrad": -1005,
        "min_angle_mrad": -3100,
        "max_angle_mrad": -160,
        "max_torque": 1106
      }
    ]
  },
  "controller": {
    "base_freq_mhz": 2429,
    "joints": [
      {
        "amp_mrad": 1386,
        "phase_mrad": -601,
        "offset_mrad": -1378,
        "harm2_amp_mrad": 425,
        "harm2_phase_mrad": 3371,
        "ground_gain": 294
      },
      {
        "amp_mrad": 899,
        "phase_mrad": 2541,
        "offset_mrad": -1332,
        "harm2_amp_mrad": 212,
        "harm2_phase_mrad": -148,
        "ground_gain": 244
      }
    ]
  }
}
```

## Run the check

```sh
node tools/desk-check/local.mjs creatures/e004.json
npm run registry
npm run serve
```

The local wrapper checks the actual slot path and file mode, then applies the same physics and comparison as the PR stage. A passing line begins with `ACCEPTED:` and reports ID, course, segments, measured metres and joules. For private experiments, the direct checker also takes a file with its slot basename in another folder.

For a first design, leave enough space below both feet, set different phases, and begin with two long ground strokes. Evaluate a small grid of frequencies and offsets on the real terrain. Change one limb's reach and try again. On ledges, change the recovery stroke so the rear foot clears the lip. Use the browser's single-frame and half-speed controls to see what happens at contact.
