"""Build the original heavy pickup and interceptor in the shared CarNage asset frame."""

import argparse
from dataclasses import dataclass
from math import cos, pi, sin, sqrt
from pathlib import Path
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_derby_compact import (
    REPO, add_export_arguments, add_wheels, bevel, block, empty, export_asset, join,
    make_material, mesh_object, ring_faces, sample_profile, tube,
)


@dataclass(frozen=True)
class Role:
    root: str
    filename: str
    palette: str
    track: float
    axle: float
    wheel_y: float
    radius: float
    wheel_width: float
    spokes: int
    framing: float
    hood: tuple[float, float, float]
    exhaust: tuple[float, float, float]
    bumper: tuple[float, float, float]


PICKUP = Role('DerbyHeavyPickup', 'derby-heavy-pickup.glb', 'Pickup', 0.90, 1.568,
              -0.60, 0.46, 1.13, 5, 7.0, (0, 0.405, 1.54),
              (0.62, -0.38, -2.58), (0, -0.09, 3.04))
INTERCEPTOR = Role('DerbyInterceptor', 'derby-interceptor.glb', 'Interceptor', 0.85, 1.376,
                   -0.425, 0.38, 1.0, 8, 6.6, (0, 0.277, 1.32),
                   (0.49, -0.219, -2.31), (0, -0.085, 2.72))
ROLES = {'pickup': PICKUP, 'sportsCar': INTERCEPTOR}

# Outer shell stations hold z, half-width, shoulder height, and top of hood or deck.
PICKUP_SHELL = [
    (-2.45, 0.69, -0.08, 0.19), (-2.33, 0.91, 0.06, 0.25),
    (-1.91, 0.98, 0.12, 0.25), (-1.56, 1.00, 0.14, 0.25),
    (-0.99, 0.97, 0.14, 0.25), (-0.61, 0.94, 0.16, 0.33),
    (0.01, 0.94, 0.17, 0.40), (0.75, 0.95, 0.18, 0.38),
    (1.19, 0.97, 0.19, 0.40), (1.55, 1.00, 0.21, 0.41),
    (2.07, 0.96, 0.18, 0.37), (2.33, 0.83, 0.12, 0.30),
    (2.45, 0.69, -0.09, 0.22),
]
INTERCEPTOR_SHELL = [
    (-2.15, 0.72, -0.07, 0.13), (-2.03, 0.88, 0.06, 0.24),
    (-1.70, 0.94, 0.12, 0.27), (-1.38, 0.95, 0.15, 0.28),
    (-0.89, 0.88, 0.13, 0.28), (-0.38, 0.82, 0.12, 0.29),
    (0.32, 0.84, 0.11, 0.30), (0.80, 0.87, 0.13, 0.29),
    (1.37, 0.95, 0.14, 0.27), (1.69, 0.87, 0.07, 0.20),
    (1.98, 0.74, -0.03, 0.13), (2.15, 0.51, -0.13, 0.01),
]

# Cabin stations hold z, width at the base, width at the roof rail and centre roof height.
PICKUP_CAB = [
    (-0.73, 0.58, 0.54, 0.41), (-0.63, 0.79, 0.67, 0.65),
    (-0.54, 0.82, 0.71, 0.84), (-0.40, 0.83, 0.74, 0.91),
    (0.08, 0.85, 0.75, 0.92), (0.45, 0.84, 0.72, 0.90),
    (0.65, 0.81, 0.67, 0.79), (0.86, 0.79, 0.62, 0.62),
    (1.01, 0.67, 0.55, 0.42),
]
INTERCEPTOR_CAB = [
    (-1.53, 0.46, 0.36, 0.308), (-1.24, 0.57, 0.46, 0.39),
    (-0.98, 0.63, 0.48, 0.49), (-0.70, 0.65, 0.49, 0.60),
    (-0.47, 0.65, 0.50, 0.66), (-0.16, 0.64, 0.50, 0.665),
    (0.15, 0.63, 0.46, 0.62), (0.46, 0.62, 0.44, 0.50),
    (0.78, 0.58, 0.40, 0.35), (0.96, 0.44, 0.38, 0.295),
]


def role_materials(role):
    pickup = role is PICKUP
    prefix = role.palette
    return {
        'paint': make_material(f'{prefix}_Paint', 'CF8D42' if pickup else '586CD0', 0.23, 0.42,
                               coat=0.16),
        'tint': make_material(f'{prefix}_Panel', '885725' if pickup else '252E65', 0.20, 0.56),
        'cream': make_material(f'{prefix}_RaceInk', 'EDE2BD', 0.06, 0.57),
        'accent': make_material(f'{prefix}_PunchedCopper', 'D45F3A' if pickup else 'FF865C',
                                0.18, 0.47),
        'black': make_material(f'{prefix}_Graphite', '343B43', 0.38, 0.56),
        'steel': make_material(f'{prefix}_WornAlloy', 'A9B3B5', 0.55, 0.34),
        'rubber': make_material(f'{prefix}_Tyre', '292D31', 0.0, 0.82),
        'glass': make_material(f'{prefix}_Glass', '334752', 0.20, 0.20, coat=0.24),
        'lamp': make_material(f'{prefix}_Headlamp', 'FFEDD1', 0.0, 0.25, emission=0.55),
        'tail': make_material(f'{prefix}_BrakeLamp', 'F34C41', 0.0, 0.32, emission=0.40),
    }


def body_shell(role, stations, materials):
    rings = sample_profile(stations, 0.065)
    floor = -0.40 if role is PICKUP else -0.225
    opening = role.radius + 0.056
    points = []
    for z, width, shoulder, top in rings:
        axle_distance = min(abs(z - role.axle), abs(z + role.axle))
        arc = sqrt(max(0.0, opening ** 2 - axle_distance ** 2))
        rocker = max(floor, role.wheel_y + arc + 0.022)
        side = max(shoulder - 0.075, rocker + 0.028)
        section = [
            (0, top + 0.017), (width * 0.33, top + 0.013), (width * 0.42, top + 0.01),
            (width * 0.51, top + 0.006), (width * 0.63, top),
            (width * 0.86, top - 0.024), (width * 0.985, shoulder + 0.035),
            (width, shoulder), (width * 0.98, side),
            (width * 0.94, rocker + 0.017), (width * 0.88, rocker), (-width * 0.88, rocker),
            (-width * 0.94, rocker + 0.017), (-width * 0.98, side), (-width, shoulder),
            (-width * 0.985, shoulder + 0.035), (-width * 0.86, top - 0.024),
            (-width * 0.63, top), (-width * 0.51, top + 0.006),
        ]
        points.extend((x, y, z) for x, y in section)
    shell = mesh_object('Profiled derby chassis', points, ring_faces(len(rings), len(section)),
                        materials['paint'], smooth=True)
    shell.data.materials.append(materials['cream'])
    shell.data.materials.append(materials['accent'])
    for face in shell.data.polygons[1:-1]:
        z = -face.center.y
        edge = (face.index - 1) % len(section)
        if role is PICKUP and 1.36 < z < 2.18 and edge == 3:
            face.material_index = 1
        if role is INTERCEPTOR and (1.02 < z < 2.0 or -1.99 < z < -1.52):
            if edge == 1:
                face.material_index = 1
            elif edge == 2:
                face.material_index = 2
    return shell


def cab_shell(role, stations, materials):
    rings = sample_profile(stations, 0.054)
    sill = 0.35 if role is PICKUP else 0.285
    points = []
    for z, base, roof, height in rings:
        drip = max(sill + 0.01, height - (0.082 if role is PICKUP else 0.123))
        section = [
            (0, height), (roof * 0.55, height - 0.004), (roof * 0.71, height - 0.009),
            (roof, drip), (base, sill), (-base, sill), (-roof, drip),
            (-roof * 0.71, height - 0.009), (-roof * 0.55, height - 0.004),
        ]
        points.extend((x, y, z) for x, y in section)
    cabin = mesh_object('Coach roof and glazing', points, ring_faces(len(rings), len(section)),
                        materials['paint'], smooth=True)
    cabin.data.materials.append(materials['glass'])
    cabin.data.materials.append(materials['cream'])
    for face in cabin.data.polygons[1:-1]:
        z = -face.center.y
        edge = (face.index - 1) % len(section)
        if role is PICKUP:
            if (edge in (3, 5) and -0.43 < z < 0.79) or (
                edge not in (3, 4, 5) and (z < -0.51 or z > 0.61)
            ):
                face.material_index = 1
        elif edge in (3, 5) or (edge != 4 and (z < -0.66 or z > 0.26)):
            face.material_index = 1
        elif edge == 1:
            face.material_index = 2
    return cabin


def teeth(name, tip_z, base_z, half_width, count, materials):
    parts = []
    for index in range(count):
        x = (index - (count - 1) / 2) * (half_width * 1.82 / count)
        width = half_width * (0.52 if count == 2 else 0.31)
        points = [
            (x - width, -0.17, base_z), (x + width, -0.17, base_z),
            (x + width, 0.10, base_z), (x - width, 0.10, base_z),
            (x - width * 0.47, -0.13, tip_z), (x + width * 0.47, -0.13, tip_z),
            (x + width * 0.42, -0.04, tip_z), (x - width * 0.42, -0.04, tip_z),
        ]
        faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
                 (3, 2, 6, 7), (1, 5, 6, 2), (0, 3, 7, 4)]
        parts.append(bevel(mesh_object(name, points, faces, materials['steel']), 0.022, 2))
    return parts


def arch_trim(role, stations, materials):
    profile = sample_profile(stations, 0.05)
    parts = []
    radius = role.radius + 0.056
    for side in (-1, 1):
        for axle in (-role.axle, role.axle):
            points = []
            for step in range(3, 16):
                angle = step * pi / 18
                z = axle + cos(angle) * radius
                width = min(profile, key=lambda station: abs(z - station[0]))[1]
                points.append((side * (width * 0.96 + 0.015), role.wheel_y + sin(angle) * radius, z))
            parts.append(tube('Flared wheel arch', points, 0.044 if role is PICKUP else 0.026,
                              materials['tint']))
    return parts


def exhaust_tips(z, y, x, radius, materials):
    parts = []
    for side in (-1, 1):
        center = side * x
        parts.append(tube('Exhaust shell', [(center, y, z + 0.21), (center, y, z)],
                          radius, materials['steel'], 12))
        parts.append(tube('Outlet', [(center, y, z + 0.004), (center, y, z - 0.003)],
                          radius * 0.72, materials['black'], 12))
    return parts


def pickup_details(m):
    ram = [
        block('Broad bumper face', (0, -0.04, 2.49), (1.91, 0.35, 0.22), m['black'], 0.058),
        block('Wrapped lower bumper', (0, -0.15, 2.64), (1.74, 0.14, 0.16), m['accent'], 0.036),
        *teeth('Plated demolition prong', 3.04, 2.54, 0.51, 2, m),
        tube('Front cage weldment', [
            (-0.94, -0.13, 2.42), (-0.88, 0.32, 2.41), (-0.67, 0.44, 2.37),
            (0.67, 0.44, 2.37), (0.88, 0.32, 2.41), (0.94, -0.13, 2.42),
        ], 0.051, m['black']),
    ]
    trim = [
        block('Recessed truck grille', (0, 0.15, 2.445), (0.84, 0.32, 0.12), m['black'], 0.068),
        block('Bed floor', (0, 0.27, -1.49), (1.48, 0.07, 1.54), m['black'], 0.04),
        block('Tailgate', (0, 0.345, -2.30), (1.66, 0.41, 0.19), m['tint'], 0.065),
        block('Tailgate reinforcement', (0, 0.27, -2.404), (1.06, 0.15, 0.045), m['steel'], 0.026),
        block('Rear chassis bumper', (0, -0.095, -2.44), (1.78, 0.2, 0.21), m['black'], 0.044),
        block('Bed toolbox', (0, 0.38, -0.893), (1.4, 0.21, 0.36), m['steel'], 0.055),
        block('Bed toolbox inset', (0, 0.497, -0.90), (1.24, 0.039, 0.29), m['black'], 0.036),
        block('Spare tire strap housing', (0.19, 0.37, -1.63), (1.07, 0.18, 0.63), m['tint'], 0.07),
        tube('Spare low-profile tire', [(0.36, 0.30, -1.58), (0.36, 0.497, -1.58)],
             0.301, m['rubber'], 28),
        tube('Spare hub', [(0.36, 0.490, -1.58), (0.36, 0.509, -1.58)], 0.183, m['steel'], 18),
        block('Spare tire strap', (0.36, 0.526, -1.58), (0.093, 0.034, 0.63), m['accent'], 0.011),
        *exhaust_tips(-2.58, -0.38, 0.62, 0.081, m),
    ]
    for y in (0.04, 0.10, 0.16, 0.22, 0.28):
        trim.append(block('Grille crossbar', (0, y, 2.513), (0.70, 0.018, 0.023), m['steel'], 0.006))
    lamps = []
    for side in (-1, 1):
        x = side * 0.64
        lamps.append(block('Pickup headlight', (x, 0.179, 2.452), (0.263, 0.145, 0.059),
                           m['lamp'], 0.037))
        trim.extend([
            block('Headlight guard', (x, 0.174, 2.412), (0.345, 0.216, 0.109), m['black'], 0.049),
            block('Pickup bed side', (side * 0.878, 0.358, -1.516), (0.19, 0.36, 1.587),
                  m['paint'], 0.05),
            block('Bed tie-down rail', (side * 0.893, 0.55, -1.530), (0.132, 0.09, 1.55),
                  m['steel'], 0.044),
            block('Sill plate', (side * 0.98, -0.255, 0.10), (0.13, 0.18, 2.16),
                  m['black'], 0.06),
            block('Door strengthening rib', (side * 0.961, 0.05, 0.1), (0.045, 0.12, 1.015),
                  m['tint'], 0.02),
            block('Brake light housing', (side * 0.805, 0.292, -2.384), (0.162, 0.27, 0.101),
                  m['black'], 0.033),
            block('Pickup tail lamp', (side * 0.807, 0.31, -2.439), (0.10, 0.188, 0.028),
                  m['tail'], 0.022),
            tube('Cage rear stay', [(side * 0.60, 0.24, -1.82), (side * 0.72, 0.88, -0.638)],
                 0.047, m['black']),
            tube('Mirror arm', [(side * 0.79, 0.454, 0.69), (side * 1.006, 0.52, 0.74)],
                 0.029, m['black']),
            block('Mirror shell', (side * 1.04, 0.535, 0.74), (0.141, 0.117, 0.123),
                  m['black'], 0.033),
        ])
        for index in range(4):
            z = -0.89 + index * 0.235
            trim.append(tube('Bed armour stitch', [(side * 0.981, 0.31, z),
                                                   (side * 0.981, 0.416, z + 0.057)],
                             0.015, m['cream'], 6))
    trim.append(tube('Rear cabin cage crown', [(-0.77, 0.43, -0.68), (-0.74, 0.86, -0.63),
                                               (-0.57, 0.95, -0.63), (0.57, 0.95, -0.63),
                                               (0.74, 0.86, -0.63), (0.77, 0.43, -0.68)],
                     0.051, m['black']))
    trim.append(block('Team roof stripe plate', (0, 0.927, -0.07), (0.39, 0.042, 0.56),
                      m['tint'], 0.014))
    for x in (-0.134, 0, 0.134):
        trim.append(block('Work beacon', (x, 0.967, -0.394), (0.072, 0.054, 0.089),
                          m['accent'], 0.019))
    return ram, trim, lamps


def interceptor_details(m):
    ram = [
        block('Low chin splitter', (0, -0.157, 2.16), (1.55, 0.13, 0.54), m['black'], 0.064),
        block('Ram spine', (0, -0.058, 2.26), (1.15, 0.16, 0.24), m['tint'], 0.036),
        *teeth('Interceptor wedge', 2.72, 2.24, 0.60, 3, m),
    ]
    trim = [
        block('Central cooling aperture', (0, -0.033, 2.115), (0.76, 0.21, 0.09),
              m['black'], 0.051),
        block('Rear diffuser', (0, -0.165, -2.15), (1.58, 0.15, 0.49), m['black'], 0.068),
        block('Raised tail spoiler', (0, 0.285, -1.959), (1.63, 0.087, 0.29),
              m['tint'], 0.039),
        block('Spoiler high visibility lip', (0, 0.315, -2.085), (1.47, 0.039, 0.075),
              m['accent'], 0.016),
        *exhaust_tips(-2.31, -0.219, 0.49, 0.070, m),
    ]
    lamps = []
    for side in (-1, 1):
        x = side * 0.548
        strip = [(side * 0.394, 0.077, 2.122), (x, 0.117, 2.029), (side * 0.67, 0.154, 1.914)]
        lenses = [(px, y + 0.044, z + 0.023) for px, y, z in strip]
        lamps.append(tube('Swept driving lamp', lenses, 0.033, m['lamp'], 8))
        trim.extend([
            tube('Swept lamp housing', strip, 0.054, m['black'], 10),
            block('Intake tunnel', (side * 0.868, -0.013, -0.99), (0.175, 0.20, 0.58),
                  m['black'], 0.057),
            tube('Side intake accent', [(side * 0.934, -0.098, -0.70),
                                       (side * 0.966, -0.097, -1.20)],
                 0.025, m['accent']),
            block('Aerodynamic skirt', (side * 0.843, -0.184, 0.07), (0.159, 0.117, 1.81),
                  m['tint'], 0.05),
            tube('Mirror extension', [(side * 0.58, 0.315, 0.53), (side * 0.803, 0.346, 0.54)],
                 0.023, m['black']),
            block('Mirror shell', (side * 0.833, 0.363, 0.54), (0.130, 0.083, 0.156),
                  m['black'], 0.031),
            block('Vertical spoiler mount', (side * 0.454, 0.221, -1.954), (0.112, 0.156, 0.162),
                  m['steel'], 0.033),
            block('Red tail light blade', (side * 0.55, 0.089, -2.126), (0.348, 0.063, 0.065),
                  m['tail'], 0.026),
        ])
        for index in range(3):
            z = 1.17 + index * 0.157
            trim.append(tube('Hood cooling slot', [(side * 0.50, 0.302 - index * 0.018, z),
                                                  (side * 0.71, 0.265 - index * 0.021, z - 0.046)],
                             0.019, m['black'], 6))
    return ram, trim, lamps


def running_gear(role, materials):
    parts = []
    for side in (-1, 1):
        for axial in (-role.axle, role.axle):
            low = role.wheel_y + 0.065
            top = role.wheel_y + 0.37
            x = side * role.track
            parts.extend([
                tube('Wishbone', [(x * 0.49, low + 0.06, axial - 0.14), (x * 0.89, low, axial),
                                  (x * 0.51, low + 0.065, axial + 0.13)],
                     0.036, materials['black']),
                tube('Damper', [(x * 0.79, low, axial), (x * 0.66, top, axial)],
                     0.031, materials['steel']),
                tube('Damper sleeve', [(x * 0.75, low + 0.13, axial), (x * 0.70, top, axial)],
                     0.044, materials['accent']),
            ])
    return parts


def assemble(role):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = role_materials(role)
    # The shared wheel generator uses the compact name for its orange hub slot.
    materials['amber'] = materials['accent']
    pickup = role is PICKUP
    shell = PICKUP_SHELL if pickup else INTERCEPTOR_SHELL
    cab = PICKUP_CAB if pickup else INTERCEPTOR_CAB
    ram, trim, lamps = pickup_details(materials) if pickup else interceptor_details(materials)
    root = empty(role.root)
    body = empty('Body', parent=root)
    join('BodyPaint', [body_shell(role, shell, materials), cab_shell(role, cab, materials)], body)
    join('BodyTrim', [*trim, *arch_trim(role, shell, materials)], body)
    join('FrontRam', ram, body)
    join('Headlights', lamps, body)
    join('RunningGear', running_gear(role, materials), body)
    add_wheels(root, materials, role.track, role.axle, role.wheel_y, role.radius,
               role.wheel_width, role.spokes)
    empty('Anchor_Hood', role.hood, root)
    empty('Anchor_Exhaust', role.exhaust, root)
    empty('Anchor_Bumper', role.bumper, root)
    return root


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('role', choices=ROLES)
    add_export_arguments(parser, None)
    args = parser.parse_args(argv)
    role = ROLES[args.role]
    args.output = args.output or REPO / 'public' / 'models' / role.filename
    export_asset(assemble(role), args, role.wheel_y - role.radius - 0.002, role.framing)


if __name__ == '__main__':
    main()
