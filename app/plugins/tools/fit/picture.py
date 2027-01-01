"""Two aligned orthographic views. The right view includes the body when present."""
import math

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def surface(scene, vertices, faces, rgb, marked=()):
    mesh = bpy.data.meshes.new("Surface")
    mesh.from_pydata(vertices.tolist(), [], faces.tolist())
    colors = np.tile(np.array([*rgb, 1], np.float32), (len(faces),1))
    if len(marked):
        colors[marked,:3] = [1.,0.07,0.025]
    attribute = mesh.color_attributes.new("Tint","FLOAT_COLOR","CORNER")
    attribute.data.foreach_set("color", np.repeat(colors,faces.shape[1],axis=0).ravel())
    mesh.color_attributes.active_color = attribute
    node = bpy.data.objects.new("Surface",mesh)
    scene.collection.objects.link(node)
    return node


def mark(scene, point, right, up, size):
    a = np.arange(64)[:,None]*(2*math.pi/64)
    unit = np.cos(a)*right + np.sin(a)*up
    p = np.vstack([point+unit*size*r for r in (0.045,0.052)])
    j = np.arange(64)
    f = np.column_stack((j,(j+1)%64,(j+1)%64+64,j+64))
    return surface(scene,p,f,(1.,0.65,0.03))


def seen_from(model, point, wish):
    """The direction nearest to the wished one from which no other part of the garment stands before the point."""
    tree = BVHTree.FromPolygons(model.p.tolist(),model.t.tolist(),all_triangles=True)
    around = [np.array([x,y,z],float) for x in (-1,0,1) for y in (-1,0,1) for z in (-1,0,1) if x or y or z]
    around = [wish]+sorted((d/np.linalg.norm(d) for d in around),key=lambda d:-(d@wish))
    for d in around:
        if tree.ray_cast(Vector(point+d*model.size*0.002),Vector(d))[0] is None:
            return d
    return wish


def capture(job, label, model, body, point, faces):
    scene = bpy.context.scene
    for ob in scene.objects:
        ob.hide_render = True
    extent = model.size
    tri = model.p[model.t[faces[0]]]
    normal = np.cross(tri[1]-tri[0],tri[2]-tri[0])
    if np.linalg.norm(normal) < extent*extent*1e-12:
        normal = np.array([0.,-1.,0.])
    normal /= np.linalg.norm(normal)
    center = (model.p[model.used].min(0)+model.p[model.used].max(0))/2
    if body and label == "through.png":
        hit = BVHTree.FromPolygons(body.p.tolist(),body.t.tolist(),all_triangles=True).find_nearest(point)
        toward = np.asarray(hit[0])-point
        if np.linalg.norm(toward) > 0:
            normal = toward/np.linalg.norm(toward)
    elif normal@(point-center) < 0:
        normal *= -1
    normal = seen_from(model,np.asarray(point,float),normal)
    direction = Vector(normal)
    orient = (-direction).to_track_quat("-Z","Y")
    right = np.array(orient @ Vector((1,0,0)))
    up = np.array(orient @ Vector((0,1,0)))
    projected = (model.p[model.used]-center)@np.column_stack((right,up))
    span = np.max(np.abs(projected))*2.35
    if span <= extent*1e-6:
        span = extent
    offsets = [-0.5,0.5] if body else [0]
    for side in offsets:
        offset = side*span*right
        if side > 0:
            # Clip precisely at the panel boundary to avoid covering the left view.
            ob = surface(scene,body.p+offset,body.t,(0.52,0.27,0.18))
            if np.min((body.p+offset-center)@right) < 0:
                bm = bmesh.new()
                bm.from_mesh(ob.data)
                bmesh.ops.bisect_plane(bm,geom=bm.verts[:]+bm.edges[:]+bm.faces[:],
                                       plane_co=center,plane_no=right,clear_inner=True)
                bm.to_mesh(ob.data)
                bm.free()
        surface(scene,model.p+offset,model.t,(0.28,0.53,0.78),faces)
        mark(scene,point+offset+normal*extent*1.5,right,up,span)
    camera = bpy.data.objects.new("View",bpy.data.cameras.new("View"))
    scene.collection.objects.link(camera)
    camera.location = center+normal*extent*4
    camera.rotation_euler = orient.to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = span*len(offsets)
    camera.data.clip_start = extent*0.001
    camera.data.clip_end = extent*12
    scene.camera = camera
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "VERTEX"
    scene.display.shading.show_backface_culling = False
    scene.world = bpy.data.worlds.new("Neutral")
    scene.world.color = (0.045,0.063,0.085)
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 512*len(offsets)
    scene.render.resolution_y = 512
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = job.image(label)
    bpy.ops.render.render(write_still=True)
