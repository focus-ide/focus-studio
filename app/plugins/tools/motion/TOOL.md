# Inspect motion

Give `motion` one animated armature in GLB, glTF, FBX or BLEND.
Choose `rig` when the scene contains several. Bake constraints and select one active action.
The tool checks the evaluated skeleton, including parent transforms. It does not simulate skin or cloth.
Use `fit` to test clothing. Facial shapes, camera cuts and animation retargeting are outside this check.

Inspect the reported action names, frame rate and inferred bones first.
Use `range:[1,25]` to restrict the sampled frames. FBX and BLEND keep the imported clock.
For glTF the densest repeated key interval suggests the rate. Set `fps` for sparse keys.
The default span includes both end keys. A fractional duration adjusts the sampling interval.
Time in `frames.json` is relative to the first measured frame. Bake subframe motion at a higher rate.
Use `size` in metres if helpers distort the standing height. `ignore` excludes bones by exact name.
If the armature itself tilts, choose an upright transform with `upright:[24]` or set size and endpoints.

Confirm the inferred feet or give `{"feet":["Foot.L","Foot.R"],"root":"Root"}`.
Automatic probes use the lower foot endpoint and toe tip (base for vertical toes), with sole offsets
from their rest heights above world zero. Explicit probes assume zero offset unless given.
For a heel 6 cm above ground use `{"feet":[{"bone":"Ankle","point":"head","sole":0.06}]}`.
Use `point:"tail"` for the tip. Supply both probes explicitly to check two endpoints.
Ground is a horizontal plane at `ground` metres in Blender world coordinates.
Slip measures travel from first contact while the probe stays low for at least `slip.hold`.
For treadmill cycles supply floor velocity in Blender XY metres per second, e.g. `belt:[-1,0]`.
Use `air` for airborne motion. Jolt measures frame deviation from a smooth path in percent of
height and degrees. Inspect sharp impacts and intentional pivots separately.

Use `stationary` to check root drift. For loops include the repeated end pose and enable `loop`.
The `walk` preset removes planar root travel from the pose comparison only.
Velocity compares three-sample slopes at both ends. Fast motion may need finer sampling.
Enable `{"joints":{"on":true,"rules":[{"bone":"Arm","max":85},{"bone":"Hinge","x":[0,110]}]}}`.
Use degrees relative to rest in the imported bone axes. Max limits the full rotation.
Local XYZ Euler intervals report excess outside the range. Avoid intervals across angle wrapping.

Open `strip.png` for marked poses. Turn the view with `view` in degrees.
The strip includes endpoints and the worst event of each check. Long paths recenter horizontally.
Thin lines link child joints to their parents. Bright segments show the imported bone axes.
The lower bar marks all flagged frames. Joint rules rank by excess degrees, other checks by ratio to limit.
Open `frames.json` to see measurements and the leading bone at each frame.
