# Derby vehicle assets

| Catalog key | Vehicle and runtime model                                                                    | Front view                               | Chase view                                    |
| ----------- | -------------------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------- |
| `beetle`    | [Rounded benchmark compact](../../public/models/derby-compact.glb)                           | [Front](previews/derby-compact.png)      | [Rear](previews/derby-compact-chase.png)      |
| `pickup`    | [Upright heavy with an open bed and a split ram](../../public/models/derby-heavy-pickup.glb) | [Front](previews/derby-heavy-pickup.png) | [Rear](previews/derby-heavy-pickup-chase.png) |
| `sportsCar` | [Low canopy interceptor with a tapering nose](../../public/models/derby-interceptor.glb)     | [Front](previews/derby-interceptor.png)  | [Rear](previews/derby-interceptor-chase.png)  |

Regenerate the runtime assets after editing their Blender Python sources in [build_derby_compact.py](build_derby_compact.py) or [build_derby_roles.py](build_derby_roles.py). The studio lighting is for asset inspection. The game uses its own environment and camera.

## Rebuild in Blender

Tested with Blender 5.2.2. The bundled glTF exporter and Cycles renderer are the only tools the generators use. Open PowerShell at the repository root and point `$blender` to your Blender executable.

```powershell
$blender = 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe'
& $blender --background --factory-startup --python-exit-code 1 --python tools/art/build_derby_compact.py --
& $blender --background --factory-startup --python-exit-code 1 --python tools/art/build_derby_roles.py -- pickup
& $blender --background --factory-startup --python-exit-code 1 --python tools/art/build_derby_roles.py -- sportsCar
```

Use `--output` to export to a different path. To save an editable Blender scene and render two review images, add arguments as shown below. The preview stage runs after GLB export, so studio objects stay outside the runtime asset.

```powershell
& $blender --background --factory-startup --python-exit-code 1 --python tools/art/build_derby_compact.py -- --blend derby-compact.blend --preview derby-compact.png --chase
& $blender --background --factory-startup --python-exit-code 1 --python tools/art/build_derby_roles.py -- pickup --blend derby-heavy-pickup.blend --preview derby-heavy-pickup.png --chase
```

## Runtime contract

The models use metres in the physics body frame. Up is +Y, the nose points toward +Z, and the driver's left is +X. Apply the simulation body's position and rotation directly to the imported model. The ram, mirrors, and tires extend beyond the bare chassis.

| Node                                                      | Use                                                                                   |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `DerbyCompact`, `DerbyHeavyPickup`, or `DerbyInterceptor` | Asset root at the simulation body origin.                                             |
| `Body`                                                    | Parent for all fixed render geometry.                                                 |
| `BodyPaint`                                               | Body and cabin geometry. Change the model's base paint material to adjust its livery. |
| `Headlights`                                              | Warm emissive driving lamps.                                                          |
| `FrontRam`                                                | Front protection and steel teeth.                                                     |
| `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`            | Suspension pivots. Wheel roll uses local +X.                                          |
| `Anchor_Hood`                                             | Engine smoke spawn.                                                                   |
| `Anchor_Exhaust`                                          | Nitro and exhaust spawn.                                                              |
| `Anchor_Bumper`                                           | Center point on the leading plane of the ram.                                         |

| Catalog key | Bare chassis W × H × L | Tire radius | Wheel pivot (left, height, front) | Base paint          |
| ----------- | ---------------------- | ----------- | --------------------------------- | ------------------- |
| `beetle`    | 1.7 × 1.2 × 3.6 m      | 0.4 m       | (+0.75, −0.55, +1.152)            | `Compact_Paint`     |
| `pickup`    | 2.0 × 1.3 × 4.9 m      | 0.46 m      | (+0.90, −0.60, +1.568)            | `Pickup_Paint`      |
| `sportsCar` | 1.9 × 0.95 × 4.3 m     | 0.38 m      | (+0.85, −0.425, +1.376)           | `Interceptor_Paint` |

The four wheel pivots share an indexed mesh within each vehicle. Geometry is grouped by part and material in a single GLB. The main paint and glazing use the glTF clearcoat extension. The assets load without a runtime decoder or external textures.

| Model        | Raw GLB | Gzip check | Triangles | Mesh primitives |
| ------------ | ------: | ---------: | --------: | --------------: |
| Compact      |  397 KB |     136 KB |    15,872 |              33 |
| Heavy pickup |  374 KB |     117 KB |    14,276 |              34 |
| Interceptor  |  249 KB |      94 KB |    12,066 |              32 |

The counts are for one complete Three.js model before shadow passes. The gzip sizes are from local compression. Measure room-wide frame costs before setting the final budget.

The GLBs provide render geometry and attachment points. The game manages steering, suspension animation, collision, lights, and damage. Use simulation contact positions for impacts on other vehicles. Clone materials before making per-vehicle changes such as damage tint or headlight emission.

## Source and provenance

The vehicles, palettes, markings, and studio setup were authored for CarNage in the generators. The files contain no imported models, logos, textures, or fonts. The physical dimensions come from the project vehicle catalog and rig constants. Distribution follows the project's asset licensing decision.
