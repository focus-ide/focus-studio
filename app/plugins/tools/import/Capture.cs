using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

// Loaded only inside the disposable copy, after the editor has imported the model.
public static class FocusImportCapture
{
    [Serializable] public class Marker { public string name; public float[] at; }
    [Serializable] public class Result
    {
        public string version = Application.unityVersion;
        public string type;
        public bool importer, loaded;
        public List<Marker> points = new List<Marker>();
        public List<string> bones = new List<string>(), materials = new List<string>();
        public int meshCount, triangles, slots, missing;
        public float[] size = new float[0];
    }
    static float[] XYZ(Vector3 v) { return new [] { v.x, v.y, v.z }; }

    public static void Read()
    {
        var args = Environment.GetCommandLineArgs();
        string file = args[Array.IndexOf(args, "-focusModel") + 1];
        var model = AssetDatabase.LoadAssetAtPath<GameObject>(file);
        var data = new Result();
        var type = AssetDatabase.GetMainAssetTypeAtPath(file);
        data.type = type == null ? "" : type.Name;
        data.loaded = model != null;
        data.importer = type != typeof(DefaultAsset) && AssetImporter.GetAtPath(file) != null;
        var bones = new HashSet<Transform>();
        var bounds = new Bounds();
        bool any = false;
        if (model != null)
        {
            foreach (var t in model.GetComponentsInChildren<Transform>(true))
                data.points.Add(new Marker { name=t.name, at=XYZ(t.position) });
            foreach (var renderer in model.GetComponentsInChildren<Renderer>(true))
            {
                var skin = renderer as SkinnedMeshRenderer;
                var filter = renderer.GetComponent<MeshFilter>();
                var mesh = skin ? skin.sharedMesh : filter ? filter.sharedMesh : null;
                if (!mesh) continue;
                if (skin)
                    foreach (var t in skin.bones)
                        if (t && bones.Add(t)) data.bones.Add(t.name);
                data.meshCount++;
                var mats = renderer.sharedMaterials;
                for (int i=0; i<mesh.subMeshCount; i++)
                {
                    if (mesh.GetTopology(i) == MeshTopology.Triangles)
                        data.triangles += (int)(mesh.GetIndexCount(i)/3);
                    data.slots++;
                    if (i>=mats.Length || !mats[i]) data.missing++;
                    else data.materials.Add(mats[i].name);
                }
                foreach (var p in mesh.vertices)
                {
                    var q = renderer.transform.TransformPoint(p);
                    if (any) bounds.Encapsulate(q);
                    else { bounds = new Bounds(q, Vector3.zero); any = true; }
                }
            }
        }
        if (any) data.size = XYZ(bounds.size);
        File.WriteAllText(Path.Combine(Application.dataPath,"..","capture.json"),JsonUtility.ToJson(data));
        Debug.Log("FOCUS_IMPORT_CAPTURE_COMPLETE");
    }
}
