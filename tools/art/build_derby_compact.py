"""Build the original CarNage compact and optional editable scene or studio previews."""

import argparse
from math import cos, pi, sin, sqrt
from pathlib import Path
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector


REPO = Path(__file__).resolve().parents[2]
DEFAULT_OUTPUT = REPO / 'public' / 'models' / 'derby-compact.glb'
CHASSIS_HALF_LENGTH = 1.8
WHEEL_RADIUS = 0.4
WHEEL_Y = -0.55
AXLE_OFFSET = 1.152
TRACK_HALF_WIDTH = 0.75
ARCH_RADIUS = 0.455
# Stations are z, half width at the beltline, shoulder height, and deck height.
BODY_STATIONS = [
    (-CHASSIS_HALF_LENGTH, 0.50, -0.14, 0.03), (-1.73, 0.68, -0.01, 0.18),
    (-1.51, 0.79, 0.08, 0.24), (-1.17, 0.85, 0.13, 0.29),
    (-0.77, 0.82, 0.14, 0.33), (-0.32, 0.79, 0.15, 0.34),
    (0.30, 0.78, 0.16, 0.35), (0.71, 0.81, 0.16, 0.32),
    (1.08, 0.85, 0.14, 0.27), (1.42, 0.81, 0.10, 0.22),
    (1.67, 0.68, 0.00, 0.13), (CHASSIS_HALF_LENGTH, 0.46, -0.12, 0.00),
]


def blender_point(point):
    """Use game coordinates throughout the model. The glTF exporter inverts this transform."""
    x, y, z = point
    return Vector((x, -z, y))


def make_material(name, color, metallic, roughness, emission=0.0, coat=0.0):
    def linear(channel):
        srgb = int(color[channel:channel + 2], 16) / 255.0
        return srgb / 12.92 if srgb <= 0.04045 else ((srgb + 0.055) / 1.055) ** 2.4

    rgba = (linear(0), linear(2), linear(4), 1.0)
    material = bpy.data.materials.new(name)
    material.diffuse_color = rgba
    surface = material.node_tree.nodes.get('Principled BSDF')
    surface.inputs['Base Color'].default_value = rgba
    surface.inputs['Metallic'].default_value = metallic
    surface.inputs['Roughness'].default_value = roughness
    surface.inputs['Coat Weight'].default_value = coat
    if emission:
        surface.inputs['Emission Color'].default_value = rgba
        surface.inputs['Emission Strength'].default_value = emission
    return material


def palette():
    return {
        'paint': make_material('Compact_Paint', '479F96', 0.24, 0.37, coat=0.18),
        'dark_paint': make_material('Compact_RepairPanel', '286761', 0.18, 0.52),
        'stripe': make_material('Compact_Cream', 'E6DEB9', 0.04, 0.49),
        'amber': make_material('Compact_HazardOrange', 'E69143', 0.09, 0.52),
        'black': make_material('Compact_Graphite', '323D44', 0.35, 0.58),
        'steel': make_material('Compact_BareSteel', 'A8B5B4', 0.55, 0.33),
        'rubber': make_material('Compact_Rubber', '2D3131', 0.0, 0.82),
        'glass': make_material('Compact_SmokedGlass', '304954', 0.21, 0.17, coat=0.25),
        'lamp': make_material('Compact_Headlamp', 'FFEDCE', 0.0, 0.24, emission=0.55),
        'tail': make_material('Compact_TailLamp', 'EC5344', 0.0, 0.36, emission=0.37),
    }


def empty(name, point=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = blender_point(point)
    return obj


def mesh_object(name, points, faces, material, *, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([blender_point(point) for point in points], [], faces)
    mesh.update()
    normals = bmesh.new()
    normals.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(normals, faces=list(normals.faces))
    normals.to_mesh(mesh)
    normals.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    for face in mesh.polygons:
        face.use_smooth = smooth
    return obj


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def bevel(obj, width, segments):
    select_only(obj)
    modifier = obj.modifiers.new('Panel edge radii', 'BEVEL')
    modifier.width = width
    modifier.segments = segments
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    return obj


def block(name, center, dimensions, material, edge=0.025):
    x, y, z = center
    dx, dy, dz = (dimension / 2 for dimension in dimensions)
    points = [
        (x - dx, y - dy, z - dz), (x + dx, y - dy, z - dz),
        (x + dx, y + dy, z - dz), (x - dx, y + dy, z - dz),
        (x - dx, y - dy, z + dz), (x + dx, y - dy, z + dz),
        (x + dx, y + dy, z + dz), (x - dx, y + dy, z + dz),
    ]
    faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
             (3, 2, 6, 7), (1, 5, 6, 2), (0, 3, 7, 4)]
    obj = mesh_object(name, points, faces, material)
    return bevel(obj, edge, 2) if edge else obj


def tube(name, points, radius, material, sides=8):
    """Sweep a small circular section along a polyline for cage, bars, and tubing."""
    vertices = []
    for index, point in enumerate(points):
        previous = Vector(points[max(index - 1, 0)])
        following = Vector(points[min(index + 1, len(points) - 1)])
        tangent = (following - previous).normalized()
        reference = Vector((0, 1, 0)) if abs(tangent.y) < 0.95 else Vector((0, 0, 1))
        axis_a = tangent.cross(reference).normalized()
        axis_b = tangent.cross(axis_a)
        for segment in range(sides):
            angle = segment * 2 * pi / sides
            section = axis_a * cos(angle) + axis_b * sin(angle)
            vertices.append(tuple(Vector(point) + radius * section))
    faces = ring_faces(len(points), sides)
    return mesh_object(name, vertices, faces, material, smooth=True)


def ring_faces(rings, sides):
    faces = [tuple(reversed(range(sides)))]
    for ring in range(rings - 1):
        for index in range(sides):
            a = ring * sides + index
            b = ring * sides + (index + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(range((rings - 1) * sides, rings * sides)))
    return faces


def join(name, objects, parent):
    """Consolidate each animated group to a mesh, with one glTF primitive per material."""
    root = objects[0]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    if len(objects) > 1:
        bpy.ops.object.join()
    root.name = name
    root.data.name = name
    root.parent = parent
    return root


def sample_profile(sections, spacing):
    """Interpolate the sculpted section stations using eased slopes along the body."""
    samples = []
    for index, start in enumerate(sections[:-1]):
        stop = sections[index + 1]
        earlier = sections[max(index - 1, 0)]
        later = sections[min(index + 2, len(sections) - 1)]
        width = stop[0] - start[0]
        count = max(1, round(width / spacing))
        for step in range(count):
            t = step / count
            blend = t * t * (3 - 2 * t)
            values = [start[0] + width * t]
            for a, b, p, q in zip(start[1:], stop[1:], earlier[1:], later[1:]):
                tangent_in = (b - p) * width / (stop[0] - earlier[0])
                tangent_out = (q - a) * width / (later[0] - start[0])
                estimate = a + (b - a) * blend + t * (1 - t) * (
                    tangent_in * (1 - t) - tangent_out * t
                )
                values.append(min(max(estimate, min(a, b)), max(a, b)))
            samples.append(tuple(values))
    return [*samples, sections[-1]]


def painted_shell(materials):
    rings = sample_profile(BODY_STATIONS, 0.053)
    points = []
    for z, width, shoulder, deck in rings:
        distance = min(abs(z - AXLE_OFFSET), abs(z + AXLE_OFFSET))
        opening = sqrt(max(0.0, ARCH_RADIUS ** 2 - distance ** 2))
        bottom = max(-0.36, WHEEL_Y + opening + 0.023)
        upper_side = max(bottom + 0.026, shoulder - 0.105)
        profile = [
            (0.0, deck + 0.011), (width * 0.15, deck + 0.009), (width * 0.30, deck + 0.007),
            (width * 0.40, deck + 0.004), (width * 0.44, deck + 0.003), (width * 0.52, deck),
            (width * 0.82, deck - 0.029), (width * 0.96, shoulder + 0.045),
            (width, shoulder), (width * 0.991, upper_side),
            (width * 0.956, bottom + 0.02), (width * 0.89, bottom),
            (-width * 0.89, bottom), (-width * 0.956, bottom + 0.02),
            (-width * 0.991, upper_side), (-width, shoulder),
            (-width * 0.96, shoulder + 0.045), (-width * 0.82, deck - 0.029),
            (-width * 0.52, deck),
        ]
        points.extend((x, y, z) for x, y in profile)
    shell = mesh_object('Coachbuilt fastback', points, ring_faces(len(rings), len(profile)),
                        materials['paint'], smooth=True)
    shell.data.materials.append(materials['stripe'])
    for polygon in shell.data.polygons[1:-1]:
        z = -polygon.center.y
        section = (polygon.index - 1) % len(profile)
        if section in (1, 3) and (0.93 < z < 1.69 or -1.71 < z < -1.10):
            polygon.material_index = 1
    return shell


def cabin(materials):
    # A long front slope and a shorter fastback produce a different outline at each end.
    stations = [
        (-1.17, 0.46, 0.31, 0.37, 0.29), (-0.96, 0.59, 0.46, 0.51, 0.35),
        (-0.66, 0.65, 0.51, 0.69, 0.50), (-0.42, 0.65, 0.54, 0.77, 0.61),
        (-0.14, 0.64, 0.55, 0.80, 0.67), (0.22, 0.63, 0.54, 0.78, 0.65),
        (0.53, 0.62, 0.44, 0.64, 0.50), (0.80, 0.56, 0.33, 0.43, 0.36),
        (0.94, 0.42, 0.26, 0.35, 0.29),
    ]
    rings = sample_profile(stations, 0.045)
    points = []
    for z, foot, top, ridge, drip in rings:
        profile = [
            (0, ridge), (top * 0.23, ridge - 0.002), (top * 0.43, ridge - 0.006),
            (top * 0.58, ridge - 0.010), (top * 0.63, ridge - 0.012),
            (top * 0.78, ridge - 0.022), (top, drip), (foot, 0.31), (-foot, 0.31),
            (-top, drip), (-top * 0.78, ridge - 0.022),
        ]
        points.extend((x, y, z) for x, y in profile)
    canopy = mesh_object('Glazed cabin', points, ring_faces(len(rings), len(profile)),
                         materials['paint'], smooth=True)
    canopy.data.materials.append(materials['glass'])
    canopy.data.materials.append(materials['black'])
    canopy.data.materials.append(materials['stripe'])
    for polygon in canopy.data.polygons[1:-1]:
        z = -polygon.center.y
        section = (polygon.index - 1) % len(profile)
        if section in (6, 8):
            polygon.material_index = 1 if -0.9 < z < 0.69 and abs(z + 0.42) > 0.037 else 2
        elif section != 7 and (z < -0.58 or z > 0.35):
            polygon.material_index = 1
        elif section in (1, 3):
            polygon.material_index = 3
    return canopy


def wrapped_arches(materials):
    profile = sample_profile(BODY_STATIONS, 0.035)
    arches = []
    for side in (-1, 1):
        for axle in (-AXLE_OFFSET, AXLE_OFFSET):
            points = []
            for step in range(3, 16):
                angle = pi * step / 18
                z = axle + ARCH_RADIUS * cos(angle)
                width = min(profile, key=lambda section: abs(section[0] - z))[1]
                points.append((side * (width * 0.96 + 0.011), WHEEL_Y + ARCH_RADIUS * sin(angle), z))
            arches.append(tube('Rolled arch lip', points, 0.026, materials['dark_paint'], 8))
    return arches


def ram(materials):
    parts = [
        block('Bumper beam', (0, -0.027, 1.87), (1.46, 0.26, 0.18), materials['black'], 0.052),
        block('Bumper inset', (0, -0.018, 1.976), (1.2, 0.122, 0.062), materials['steel'], 0.016),
        tube('Front cage', [(-0.74, -0.07, 1.77), (-0.69, 0.25, 1.66), (-0.53, 0.28, 1.76),
                            (0.53, 0.28, 1.76), (0.69, 0.25, 1.66), (0.74, -0.07, 1.77)],
             0.037, materials['black']),
    ]
    for x in (-0.45, 0.0, 0.45):
        points = [
            (x - 0.135, -0.124, 1.92), (x + 0.135, -0.124, 1.92),
            (x + 0.111, 0.136, 1.94), (x - 0.111, 0.136, 1.94),
            (x - 0.064, -0.078, 2.365), (x + 0.064, -0.078, 2.365),
            (x + 0.06, -0.027, 2.365), (x - 0.06, -0.027, 2.365),
        ]
        faces = [(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
                 (3, 2, 6, 7), (1, 5, 6, 2), (0, 3, 7, 4)]
        parts.append(bevel(mesh_object('Folded ram tooth', points, faces, materials['steel']),
                           0.012, 2))
    for side in (-1, 1):
        parts.append(block('Ram end cap', (side * 0.66, -0.024, 1.997),
                           (0.16, 0.168, 0.09), materials['amber'], 0.026))
        parts.extend(tube('Ram bolt', [(side * x, 0.072, 1.98), (side * x, 0.072, 2.007)],
                          0.018, materials['black'], 6) for x in (0.54, 0.63))
    return parts


def headlamp_parts(materials):
    housings, lenses = [], []
    for side in (-1, 1):
        x = 0.49 * side
        housings.append(block('Gasket', (x, 0.125, 1.683), (0.345, 0.20, 0.144),
                              materials['black'], 0.045))
        lenses.append(block('Warm driving lamp', (x, 0.13, 1.761), (0.25, 0.122, 0.035),
                            materials['lamp'], 0.025))
        housings.append(block('Outer marker', (x + 0.158 * side, 0.125, 1.735),
                              (0.049, 0.102, 0.036), materials['amber'], 0.016))
    return housings, lenses


def sides_and_grille(materials):
    parts = [
        block('Radiator surround', (0, 0.08, 1.767), (0.54, 0.21, 0.09),
              materials['black'], 0.048),
        block('Rear crash bar', (0, -0.157, -1.788), (1.32, 0.19, 0.18),
              materials['black'], 0.041),
        block('Rear pull plate', (0, -0.102, -1.887), (0.39, 0.09, 0.041),
              materials['steel'], 0.015),
        tube('Exhaust outlet', [(0.41, -0.29, -1.63), (0.41, -0.29, -1.91)],
             0.077, materials['steel'], 12),
        tube('Exhaust recess', [(0.41, -0.29, -1.90), (0.41, -0.29, -1.913)],
             0.058, materials['black'], 12),
    ]
    for y in (0.027, 0.065, 0.103, 0.141):
        parts.append(block('Grille slat', (0, y, 1.818), (0.46, 0.015, 0.016),
                           materials['steel'], 0.004))
    for side in (-1, 1):
        parts.extend([
            block('Rocker reinforcement', (side * 0.769, -0.265, 0), (0.134, 0.14, 1.39),
                  materials['black'], 0.055),
            block('Satin sill wear plate', (side * 0.847, -0.285, -0.06), (0.043, 0.065, 0.91),
                  materials['steel'], 0.014),
            block('Door number panel', (side * 0.790, -0.011, -0.06), (0.035, 0.204, 0.461),
                  materials['stripe'], 0.019),
            block('Door latch', (side * 0.797, 0.093, -0.43), (0.034, 0.042, 0.126),
                  materials['black'], 0.012),
            tube('Mirror stem', [(side * 0.6, 0.31, 0.49), (side * 0.796, 0.38, 0.47)],
                 0.023, materials['black'], 8),
            block('Mirror pod', (side * 0.815, 0.394, 0.47), (0.143, 0.092, 0.109),
                  materials['black'], 0.031),
            block('Rear lamp surround', (side * 0.49, 0.054, -1.734), (0.24, 0.133, 0.084),
                  materials['black'], 0.025),
            block('Rear brake light', (side * 0.49, 0.065, -1.781), (0.183, 0.073, 0.029),
                  materials['tail'], 0.02),
        ])
        # A simple stencilled 07 reads from the chase camera without relying on a font or texture.
        x = side * 0.812
        for line in (
            ((0.034, -0.16), (0.034, -0.077), (-0.075, -0.077), (-0.075, -0.16), (0.034, -0.16)),
            ((0.034, -0.021), (0.034, 0.067), (-0.074, 0.027)),
        ):
            points = [(x, y, z if side < 0 else -0.12 - z) for y, z in line]
            parts.append(tube('Race stencil', points, 0.009, materials['black'], 5))
        rng = random.Random(23 + side)
        for index in range(9):
            z = -0.66 + index * 0.151
            y = -0.20 + rng.random() * 0.145
            if -0.27 < z < 0.19 and y > -0.11:
                continue
            width = 0.78 - (0.009 if abs(z) < 0.32 else 0)
            length = 0.022 + rng.random() * 0.056
            parts.append(tube('Streak of exposed metal',
                              [(side * width, y, z), (side * width, y + 0.012, z + length)],
                              0.005, materials['steel'], 5))
    return parts


def stripe_and_roof_parts(materials):
    parts = [
        block('Roof tag', (-0.15, 0.796, -0.25), (0.20, 0.081, 0.19),
              materials['black'], 0.031),
        block('Roof tag inlay', (-0.15, 0.841, -0.25), (0.144, 0.025, 0.132),
              materials['amber'], 0.012),
    ]
    for side in (-1, 1):
        x = side * 0.426
        parts.append(tube('Roof reinforcement',
                          [(x, 0.578, -0.70), (x, 0.763, -0.43), (x, 0.794, -0.21),
                           (x, 0.784, 0.10), (x, 0.623, 0.42)],
                          0.026, materials['black']))
    return parts


def wheel_mesh(materials, pivot, spokes):
    # Stepped radial profile yields independent sidewalls, shoulders and shallow tread blocks.
    profile = [(-0.146, 0.251), (-0.17, 0.315), (-0.164, 0.355), (-0.123, 0.388),
               (-0.084, WHEEL_RADIUS - 0.003), (0.084, WHEEL_RADIUS - 0.003),
               (0.123, 0.388), (0.164, 0.355),
               (0.17, 0.315), (0.146, 0.251)]
    segments = 36
    points = []
    for section, (x, radius) in enumerate(profile):
        for segment in range(segments):
            angle = 2 * pi * segment / segments
            offset = 0.003 if section in (4, 5) and segment % 4 in (0, 1, 2) else 0
            points.append((x, (radius + offset) * cos(angle), (radius + offset) * sin(angle)))
    tyre = mesh_object('Rounded rally tyre', points, ring_faces(len(profile), segments),
                       materials['rubber'], smooth=True)
    parts = [
        tyre,
        tube('Wheel barrel', [(0.106, 0, 0), (0.176, 0, 0)], 0.262, materials['steel'], 24),
        tube('Recessed centre', [(0.175, 0, 0), (0.18, 0, 0)], 0.222, materials['black'], 24),
        tube('Wheel centre lock', [(0.182, 0, 0), (0.216, 0, 0)], 0.074, materials['amber'], 10),
    ]
    for spoke in range(spokes):
        angle = spoke * 2 * pi / spokes
        ay, az = cos(angle), sin(angle)
        parts.append(tube('Wheel spoke', [(0.186, ay * 0.065, az * 0.065),
                                          (0.201, ay * 0.145, az * 0.145),
                                          (0.185, ay * 0.238, az * 0.238)],
                          0.022, materials['steel'], 6))
    return join('WheelAssembly_FL', parts, pivot)


def add_wheels(parent, materials, track, axle, height, radius=WHEEL_RADIUS, width=1.0, spokes=6):
    pivots = [
        empty(f'Wheel_{end}{side}', (x, height, z), parent)
        for end, z in (('F', axle), ('R', -axle))
        for side, x in (('L', track), ('R', -track))
    ]
    front_left = wheel_mesh(materials, pivots[0], spokes)
    if radius != WHEEL_RADIUS or width != 1.0:
        radial_scale = radius / WHEEL_RADIUS
        front_left.data.transform(Matrix.Diagonal((width, radial_scale, radial_scale, 1.0)))
    for pivot in pivots[1:]:
        side = pivot.name[-1]
        wheel = bpy.data.objects.new(f'WheelAssembly_{pivot.name[-2:]}', front_left.data)
        bpy.context.collection.objects.link(wheel)
        wheel.parent = pivot
        if side == 'R':
            wheel.rotation_euler.z = pi


def suspension(materials):
    parts = [
        block('Lower skid rails', (0, -0.368, 0), (0.78, 0.104, 2.99), materials['black'], 0.043),
    ]
    for side in (-1, 1):
        for axle in (-AXLE_OFFSET, AXLE_OFFSET):
            parts.append(tube('Control arm', [(side * 0.36, -0.371, axle - 0.125),
                                             (side * 0.67, -0.485, axle),
                                             (side * 0.37, -0.37, axle + 0.125)],
                              0.037, materials['black']))
            parts.append(tube('Shock body', [(side * 0.60, -0.478, axle),
                                            (side * 0.55, -0.175, axle)],
                              0.029, materials['steel']))
            spring = []
            for step in range(37):
                fraction = step / 36
                angle = 2 * pi * fraction * 4
                spring.append((side * (0.6 - 0.05 * fraction) + 0.048 * cos(angle),
                               -0.45 + 0.244 * fraction, axle + 0.048 * sin(angle)))
            parts.append(tube('Shock coil', spring, 0.01, materials['amber'], 6))
    return parts


def build_asset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    materials = palette()
    root = empty('DerbyCompact')
    body = empty('Body', parent=root)
    join('BodyPaint', [painted_shell(materials), cabin(materials)], body)
    lamp_housings, lamps = headlamp_parts(materials)
    join('Headlights', lamps, body)
    join('FrontRam', ram(materials), body)
    join('BodyTrim', [*lamp_housings, *wrapped_arches(materials), *sides_and_grille(materials),
                      *stripe_and_roof_parts(materials)], body)
    join('RunningGear', suspension(materials), body)
    add_wheels(root, materials, TRACK_HALF_WIDTH, AXLE_OFFSET, WHEEL_Y)
    empty('Anchor_Hood', (0, 0.326, 1.06), root)
    empty('Anchor_Exhaust', (0.41, -0.29, -1.916), root)
    empty('Anchor_Bumper', (0, -0.063, 2.365), root)
    return root


def studio_camera(scene, point, target, framing):
    data = bpy.data.cameras.new('Studio camera')
    camera = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(camera)
    camera.location = blender_point(point)
    camera.rotation_euler = (blender_point(target) - camera.location).to_track_quat(
        '-Z', 'Y'
    ).to_euler()
    data.type = 'ORTHO'
    data.ortho_scale = framing
    scene.camera = camera
    return camera


def studio_light(scene, name, location, target, color, energy, width):
    data = bpy.data.lights.new(name, 'AREA')
    data.color = color
    data.energy = energy
    data.shape = 'DISK'
    data.size = width
    light = bpy.data.objects.new(name, data)
    scene.collection.objects.link(light)
    light.location = blender_point(location)
    light.rotation_euler = (blender_point(target) - light.location).to_track_quat(
        '-Z', 'Y'
    ).to_euler()


def preview(path, chase, ground=-0.952, framing=5.82):
    scene = bpy.context.scene
    floor = make_material('Studio floor', '35454D', 0.07, 0.65)
    block('Studio backdrop', (0, ground - 0.1, 0), (200, 0.2, 200), floor, 0)
    scene.world = bpy.data.worlds.new('Studio world')
    world = scene.world.node_tree.nodes.get('Background')
    world.inputs['Color'].default_value = (0.37, 0.53, 0.61, 1)
    world.inputs['Strength'].default_value = 0.32
    studio_light(scene, 'Warm key', (3.6, 5.4, 4.1), (0, 0, 0), (1.0, 0.83, 0.65), 1050, 4.0)
    studio_light(scene, 'Blue fill', (-4, 2.7, 2.4), (0, 0, 0), (0.64, 0.82, 1.0), 800, 4.2)
    studio_light(scene, 'Cool rim', (0.4, 3.4, -4.7), (0, 0, 0), (0.69, 0.88, 1.0), 1250, 3.2)
    camera = studio_camera(scene, (5.5, 3.1, 6.6), (0, -0.085, 0.17), framing)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 20
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1000
    scene.render.resolution_y = 660
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    path.parent.mkdir(parents=True, exist_ok=True)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    if chase:
        camera.location = blender_point((1.6, 2.85, -7.5))
        camera.rotation_euler = (blender_point((0, -0.05, 0.1)) - camera.location).to_track_quat(
            '-Z', 'Y'
        ).to_euler()
        scene.render.filepath = str(path.with_stem(f'{path.stem}-chase'))
        bpy.ops.render.render(write_still=True)


def export_asset(root, args, ground=-0.952, framing=5.82):
    output = args.output.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB', export_yup=True,
                              export_animations=False, export_extras=False)
    if args.blend:
        blend = args.blend.resolve()
        blend.parent.mkdir(parents=True, exist_ok=True)
        select_only(root)
        bpy.ops.wm.save_as_mainfile(filepath=str(blend))
    if args.preview:
        preview(args.preview.resolve(), args.chase, ground, framing)


def add_export_arguments(parser, default_output):
    parser.add_argument('--output', type=Path, default=default_output)
    parser.add_argument('--blend', type=Path)
    parser.add_argument('--preview', type=Path)
    parser.add_argument('--chase', action='store_true', help='Also render a rear angle preview.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    add_export_arguments(parser, DEFAULT_OUTPUT)
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args = parser.parse_args(argv)
    export_asset(build_asset(), args)


if __name__ == '__main__':
    main()
