"""Small self-contained glTF clips with known world motion, Y up."""
import base64
import json
import math
import struct


def example(kind,count=9,scale=1,rate=24):
    bones = [
        ("Root",None,(0,0.9,0)),("Chest",0,(0,1.37,0)),("Neck",1,(0,1.55,0)),("Head",2,(0,1.78,0)),
        ("Hip.L",0,(-0.15,0.88,0)),("Knee.L",4,(-0.15,0.43,0)),("LeftFoot",5,(-0.15,0,0)),
        ("Toe.L",6,(-0.15,0,0.19)),("Hip.R",0,(0.15,0.88,0)),("Knee.R",8,(0.15,0.43,0)),
        ("Foot.R",9,(0.15,0,0)),("Toe.R",10,(0.15,0,0.19)),
        ("Shoulder.L",1,(-0.26,1.37,0)),("Elbow.L",12,(-0.42,1.05,0)),("Hand.L",13,(-0.44,0.82,0.08)),
        ("Shoulder.R",1,(0.26,1.37,0)),("Elbow.R",15,(0.42,1.05,0)),("Hand.R",16,(0.44,0.82,0.08))
    ]
    if kind=="unknown":
        bones = [(f"Marker{i}",p,v) for i,(_,p,v) in enumerate(bones)]
    if kind in ("raised","toe","dip"):
        for i in [6,7,10,11]:
            name, parent, (x,_,z) = bones[i]
            bones[i] = name,parent,(x,0.055,z)
    if kind=="ankles":
        bones[5] = ("Ankle.L",4,(-0.15,0.43,0))
        bones[9] = ("Ankle.R",8,(0.15,0.43,0))
    nodes,views,acc,blob = [],[],[],bytearray()
    for i,(name,parent,p) in enumerate(bones):
        origin = bones[parent][2] if parent is not None else (0,0,0)
        nodes.append({"name":name,"translation":[(a-b)*scale for a,b in zip(p,origin)]})
        if parent is not None:
            nodes[parent].setdefault("children",[]).append(i)

    def array(data,typ,n,fmt="f",**extra):
        data = list(data)
        buf = struct.pack("<"+str(len(data))+fmt,*data)
        views.append({"buffer":0,"byteOffset":len(blob),"byteLength":len(buf)})
        blob.extend(buf)
        acc.append(dict(bufferView=len(views)-1,componentType=5126 if fmt=="f" else 5123,
                        count=len(data)//n,type=typ,**extra))
        return len(acc)-1

    binds = array((a for _,_,(x,y,z) in bones for a in
                   [1,0,0,0,0,1,0,0,0,0,1,0,-x*scale,-y*scale,-z*scale,1]),"MAT4",16)
    attrs = dict(POSITION=array([-0.1,0,0,0.1,0,0,0,0.1,0],"VEC3",3,min=[-0.1,0,0],max=[0.1,0.1,0]),
                 JOINTS_0=array([0,0,0,0]*3,"VEC4",4,"H"),WEIGHTS_0=array([1,0,0,0]*3,"VEC4",4))
    doc = dict(asset={"version":"2.0"},scene=0,scenes=[{"nodes":[0,len(nodes)]}],nodes=nodes,
               skins=[dict(joints=list(range(len(bones))),inverseBindMatrices=binds,skeleton=0)],
               meshes=[dict(primitives=[dict(attributes=attrs)])],accessors=acc,bufferViews=views)
    nodes.append(dict(name="Badge",mesh=0,skin=0))
    times = array([i/rate for i in range(count)],"SCALAR",1,min=[0],max=[(count-1)/rate])
    samplers,channels = [],[]

    def track(node,path,values):
        k = 3 if path=="translation" else 4
        channels.append(dict(sampler=len(samplers),target=dict(node=node,path=path)))
        output = array((x for row in values for x in row),"VEC"+str(k),k)
        samplers.append(dict(input=times,output=output,interpolation="LINEAR"))

    u = [i/(count-1) for i in range(count)]
    travel = [0.24*t if kind in ("walk","unknown") else 0.1 if kind=="spike" and t==0.5
              else 0.15*math.sin(math.pi*t) if kind=="return" else 0 for t in u]
    if kind=="pulse":
        travel[1+count//2] = 0.03
    if kind=="cycle":
        travel = [0.50*math.cos(2*math.pi*t) for t in u]
    track(0,"translation",[(x*scale,0.9*scale,0) for x in travel])
    if kind in ("sink","touch","slip","lift","demo","ankles","raised","dip"):
        ankle = nodes[6]["translation"]
        distance = 0.13 if kind in ("slip","lift","demo","raised") else 0
        y = {"sink":-0.075,"touch":-0.003,"lift":0.16,"ankles":-0.075,"dip":-0.03}.get(kind,0)
        track(6,"translation",[(x+distance*t*scale,h+(y-0.08*(t==0.5 and kind=="demo"))*scale,z)
                               for t in u for x,h,z in [ankle]])
    if kind=="toe":
        x,h,z = nodes[7]["translation"]
        track(7,"translation",[(x,h-0.045*t,z) for t in u])
    if kind=="run":
        for i,sign in [(6,1),(10,-1)]:
            x,h,z = nodes[i]["translation"]
            track(i,"translation",[(x,h+0.12*(1+sign*math.cos(t*2*math.pi)),z+sign*0.52*math.sin(t*2*math.pi)) for t in u])
    if kind=="swing":
        track(12,"rotation",[(0,0,math.sin(a),math.cos(a)) for a in [0.68*math.cos(t*2*math.pi) for t in u]])
    if kind in ("bend","small","twist","demo","turnBack"):
        angle = {"small":12,"bend":72,"twist":95,"demo":88,"turnBack":45}[kind]
        arc = [(math.sin(math.pi*t) if kind in ("demo","turnBack") else t)*math.radians(angle)/2 for t in u]
        track(12,"rotation",[(0,math.sin(a),0,math.cos(a)) if kind=="twist" else
                              (0,0,-math.sin(a),math.cos(a)) for a in arc])
    if kind!="still":
        doc["animations"]=[dict(name="Test",channels=channels,samplers=samplers)]
    uri = "data:application/octet-stream;base64,"+base64.b64encode(blob).decode()
    doc["buffers"] = [dict(byteLength=len(blob),uri=uri)]
    return json.dumps(doc)


def sample(name,kind,key,verdict="clean",count=9,scale=1,rate=24,**settings):
    expect = {"verdict":verdict}
    if verdict=="partly":
        expect["unchecked"] = [key]
    if verdict in ("look","fault"):
        expect["finds"] = {key:1}
    return dict(name=name,make=lambda kit:[kit.file("take.gltf",example(kind,count,scale,rate))],
                set={"only":[key],**settings},expect=expect)


rule = {"rules":[{"bone":"Shoulder.L","max":45}]}


def tilt(kit):
    import bpy
    bpy.ops.import_scene.gltf(filepath=kit.file("take.gltf",example("sink")))
    rig = next(r for r in bpy.context.scene.objects if r.type=="ARMATURE")
    rig.rotation_mode = "XYZ"
    for frame,tilt_angle in [(0,math.pi/2),(2,0)]:
        rig.rotation_euler.x = tilt_angle
        rig.keyframe_insert(data_path="rotation_euler",frame=frame)
    path = kit.file("fall.blend")
    bpy.ops.wm.save_as_mainfile(filepath=path,check_existing=False,copy=True)
    return [path]


def mixed_rules(kit):
    from main import Report
    from types import SimpleNamespace
    report = Report(None,SimpleNamespace(names=["Arm","Knee"],frames=[0],fps=24))
    report.series("joints","max.Arm",[145.0],85,"°",[0])
    report.series("joints","x.Knee",[0.01],0,"°",[1])
    if report.hits["joints"][2]!="max.Arm":
        raise ValueError("A tiny axis excess masked the largest joint violation")
    return [kit.file("take.gltf",example("bend"))]


def toe_marker(kit):
    from motion_clip import feet_for
    import numpy as np
    from types import SimpleNamespace
    take = SimpleNamespace(names=["LeftToe","RightToe"],size=2,rest=np.array([
        [[0.,0.,0.04],[0.,0.,0.23]],[[0.,0.,0.04],[0.,0.19,0.04]]]))
    if feet_for(take,[])[0] != [(0,0,0.04),(1,1,0.04)]:
        raise ValueError("Wrong imported toe offsets")
    return [kit.file("take.gltf",example("toe"))]


def converted(ext):
    def make(kit):
        import bpy
        bpy.ops.import_scene.gltf(filepath=kit.file("take.gltf",example("sink")))
        scene = bpy.context.scene
        scene.frame_start,scene.frame_end = 0,8
        path = kit.file("take."+ext)
        if ext=="blend":
            bpy.ops.wm.save_as_mainfile(filepath=path,check_existing=False,copy=True)
        else:
            bpy.ops.export_scene.fbx(filepath=path,add_leaf_bones=False,bake_anim_use_all_actions=False,
                                     bake_anim_use_nla_strips=False,bake_anim_simplify_factor=0)
        return [path]
    return dict(name=ext+" with foot below floor",make=make,set={"only":["floor"],"feet":[{"bone":"LeftFoot","point":"head"}]},
                expect={"verdict":"fault","finds":{"floor":1}})


SAMPLES = [
    converted("blend"),converted("fbx"),
    {"name":"angle limits ranked by excess","make":mixed_rules,"set":{"only":["joints"],"joints":rule},
     "expect":{"verdict":"fault","finds":{"joints":1}}},
    sample("feet preferred to ankle helpers","ankles","floor","fault"),
    {"name":"moving armature starts horizontal","make":tilt,"set":{"only":["floor"]},
     "expect":{"verdict":"partly","unchecked":["floor"]}},
    {"name":"explicit upright reference","make":tilt,"set":{"only":["floor"],"upright":[2],"range":[0,8]},
     "expect":{"verdict":"fault","finds":{"floor":1}}},
    sample("planted foot slides","slip","slip","look"),
    sample("slide at raised rest height","raised","slip","look"),
    sample("floor through raised sole","dip","floor","fault"),
    {"name":"toe alone penetrates floor","make":toe_marker,"set":{"only":["floor"]},
     "expect":{"verdict":"fault","finds":{"floor":1}}},
    sample("matching treadmill velocity","walk","slip",belt=[0.72,0]),
    sample("wrong treadmill velocity","walk","slip","look",belt=[0.35,0]),
    sample("lifted foot travels","lift","slip"),
    sample("sole crosses the floor","sink","floor","fault"),
    sample("small floor tolerance","touch","floor"),
    sample("scaled actor","sink","floor","fault",scale=0.1),
    sample("single bad frame","spike","jolt","look"),
    sample("3 cm pulse at 24 fps","pulse","jolt","look",count=25),
    sample("3 cm pulse at 60 fps","pulse","jolt","look",count=61,rate=60),
    sample("smooth run","run","jolt",count=17,rate=30),
    sample("fast smooth swing","swing","jolt",count=25,rate=30),
    sample("constant velocity","walk","jolt"),
    sample("root returns after excursion","return","drift","look"),
    sample("still root","slip","drift"),
    sample("pose jumps","bend","seam","fault"),
    sample("travel compensated","walk","seam",moving=True),
    sample("same pose different speeds","return","speed","look"),
    sample("same velocity at both ends","walk","speed"),
    sample("smooth extremum at 30 fps","cycle","speed",count=22,rate=30),
    sample("smooth turning extremum","swing","speed",count=22,rate=30),
    sample("last key at 0.8 seconds","walk","speed",count=25,rate=30,speed={"change":0.01}),
    sample("angular speed mismatch","turnBack","speed","look",speed={"change":100}),
    sample("shoulder beyond limit","bend","joints","fault",joints=rule),
    sample("shoulder within limit","small","joints",joints=rule),
    sample("twist about bone","twist","joints","fault",joints=rule),
    sample("joint missing","small","joints","partly",joints={"rules":[{"bone":"Shoulder.X","max":90}]}),
    sample("missing feet","unknown","slip","partly"),
    sample("explicit marker","unknown","slip","look",feet=[{"bone":"Marker6","point":"head"}]),
    sample("no support phase","lift","slip","partly",feet=["LeftFoot"]),
    sample("missing action","still","floor","partly"),
    sample("too few frames for speed","walk","speed","partly",count=2),
    sample("slide check disabled","walk","floor",slip=False),
    sample("two hundred forty frames","walk","jolt",count=240),
    {"name":"misspelled axis","make":lambda kit:[kit.file("take.gltf",example("bend"))],
     "set":{"joints":{"on":True,"rules":[{"bone":"Shoulder.L","axis":30}]}},
     "expect":{"wrong":"each joint rule needs"}},
]
