extends SceneTree

var points := []
var bones := []
var materials := []
var meshes := 0
var triangles := 0
var slots := 0
var unused := 0
var lower := Vector3(INF, INF, INF)
var upper := Vector3(-INF, -INF, -INF)


func xyz(v: Vector3) -> Array:
    return [v.x, v.y, v.z]


func record_mesh(mesh: Mesh, world: Transform3D, node: MeshInstance3D = null) -> void:
    meshes += 1
    for i in mesh.get_surface_count():
        var mat = node.get_active_material(i) if node else mesh.surface_get_material(i)
        slots += 1
        if mat == null:
            unused += 1
        else:
            materials.append(mat.resource_name)
        var arrays := mesh.surface_get_arrays(i)
        if arrays.is_empty() or arrays[Mesh.ARRAY_VERTEX] == null:
            continue
        var vertices = arrays[Mesh.ARRAY_VERTEX]
        var indices = arrays[Mesh.ARRAY_INDEX]
        if mesh.surface_get_primitive_type(i) == Mesh.PRIMITIVE_TRIANGLES:
            triangles += int((indices.size() if indices != null else vertices.size()) / 3.0)
        for v in vertices:
            var p: Vector3 = world * v
            lower = lower.min(p)
            upper = upper.max(p)


func visit(node: Node, parent: Transform3D) -> void:
    var world := parent
    if node is Node3D:
        world = node.transform if node.top_level else parent * node.transform
        points.append({"name":str(node.name),"at":xyz(world.origin)})
    if node is Skeleton3D:
        for i in node.get_bone_count():
            var bone = node.get_bone_name(i)
            bones.append(bone)
            points.append({"name":bone,"at":xyz(world * node.get_bone_global_rest(i).origin)})
    if node is MeshInstance3D and node.mesh:
        record_mesh(node.mesh,world,node)
    for child in node.get_children():
        visit(child,world)


func _initialize() -> void:
    var args := OS.get_cmdline_user_args()
    var file = "res://"+args[0]
    var imported := FileAccess.file_exists(file+".import")
    var model = load(file) if imported else null
    if model is PackedScene:
        var root = model.instantiate()
        if root:
            visit(root,Transform3D.IDENTITY)
            root.free()
    elif model is Mesh:
        record_mesh(model,Transform3D.IDENTITY)
    var valid := lower.is_finite() and upper.is_finite()
    var output := FileAccess.open("res://capture.json",FileAccess.WRITE)
    output.store_string(JSON.stringify({"version":Engine.get_version_info().string,"meshCount":meshes,
        "importer":imported,"loaded":model != null,"type":model.get_class() if model else "",
        "triangles":triangles,"points":points,"bones":bones,"materials":materials,
        "missing":unused,"slots":slots,"size":xyz(upper-lower) if valid else []}))
    output.close()
    print("FOCUS_IMPORT_CAPTURE_COMPLETE")
    quit()
