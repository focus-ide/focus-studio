# Puts an .ico into a Windows exe (the icon group the exe already has is replaced), with the system's own
# UpdateResource API. Used after packing: electron-builder's own exe editing is off (signAndEditExecutable: false).
param([Parameter(Mandatory)][string]$Exe, [Parameter(Mandatory)][string]$Ico, [string]$Product, [string]$Version = "0.0.0")
$ErrorActionPreference = "Stop"

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;

public static class ExeIcon {
    const uint LOAD_LIBRARY_AS_DATAFILE = 0x2;
    static readonly IntPtr RT_ICON = (IntPtr)3, RT_GROUP_ICON = (IntPtr)14;
    delegate bool EnumNameProc(IntPtr h, IntPtr type, IntPtr name, IntPtr p);
    delegate bool EnumLangProc(IntPtr h, IntPtr type, IntPtr name, ushort lang, IntPtr p);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string file, IntPtr h, uint flags);
    [DllImport("kernel32.dll")] static extern bool FreeLibrary(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool EnumResourceNames(IntPtr h, IntPtr type, EnumNameProc cb, IntPtr p);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool EnumResourceLanguages(IntPtr h, IntPtr type, IntPtr name, EnumLangProc cb, IntPtr p);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string file, bool deleteAll);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool UpdateResource(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool UpdateResource(IntPtr h, IntPtr type, string name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool EndUpdateResource(IntPtr h, bool discard);

    public static string Set(string exe, string ico) {
        // The exe's first icon group: its name (number or string) and language.
        object groupName = (IntPtr)1; ushort lang = 1033; bool found = false;
        var lib = LoadLibraryEx(exe, IntPtr.Zero, LOAD_LIBRARY_AS_DATAFILE);
        if (lib == IntPtr.Zero) throw new Exception("cannot open " + exe + ": " + Marshal.GetLastWin32Error());
        try {
            EnumResourceNames(lib, RT_GROUP_ICON, (h, t, n, p) => {
                groupName = ((ulong)n.ToInt64() >> 16) == 0 ? (object)n : Marshal.PtrToStringUni(n);
                EnumResourceLanguages(h, t, n, (h2, t2, n2, l, p2) => { lang = l; return false; }, IntPtr.Zero);
                found = true;
                return false;
            }, IntPtr.Zero);
        } finally { FreeLibrary(lib); }

        var bytes = File.ReadAllBytes(ico);
        int count = BitConverter.ToUInt16(bytes, 4);
        var group = new MemoryStream();
        var w = new BinaryWriter(group);
        w.Write((ushort)0); w.Write((ushort)1); w.Write((ushort)count);
        var images = new List<byte[]>();
        for (int i = 0; i < count; i++) {
            int e = 6 + i * 16;
            int size = BitConverter.ToInt32(bytes, e + 8), offset = BitConverter.ToInt32(bytes, e + 12);
            var img = new byte[size];
            Array.Copy(bytes, offset, img, 0, size);
            images.Add(img);
            ushort planes = BitConverter.ToUInt16(bytes, e + 4), bpp = BitConverter.ToUInt16(bytes, e + 6);
            w.Write(bytes[e]); w.Write(bytes[e + 1]); w.Write(bytes[e + 2]); w.Write((byte)0);
            w.Write(planes == 0 ? (ushort)1 : planes); w.Write(bpp == 0 ? (ushort)32 : bpp);
            w.Write(size); w.Write((ushort)(i + 1));
        }
        var groupBytes = group.ToArray();

        var upd = BeginUpdateResource(exe, false);
        if (upd == IntPtr.Zero) throw new Exception("cannot edit " + exe + ": " + Marshal.GetLastWin32Error());
        bool ok = true;
        for (int i = 0; i < images.Count; i++) ok &= UpdateResource(upd, RT_ICON, (IntPtr)(i + 1), lang, images[i], (uint)images[i].Length);
        if (groupName is string) ok &= UpdateResource(upd, RT_GROUP_ICON, (string)groupName, lang, groupBytes, (uint)groupBytes.Length);
        else ok &= UpdateResource(upd, RT_GROUP_ICON, (IntPtr)groupName, lang, groupBytes, (uint)groupBytes.Length);
        if (!ok) { EndUpdateResource(upd, true); throw new Exception("UpdateResource failed: " + Marshal.GetLastWin32Error()); }
        if (!EndUpdateResource(upd, false)) throw new Exception("EndUpdateResource failed: " + Marshal.GetLastWin32Error());
        return (found ? "replaced group " : "added group ") + groupName + " (lang " + lang + "), " + count + " images";
    }

    // Version passport (RT_VERSION): Task Manager, Explorer's Details and "Open with" read the name from here.
    static readonly IntPtr RT_VERSION = (IntPtr)16;
    static void Align(BinaryWriter w) { while (w.BaseStream.Position % 4 != 0) w.Write((byte)0); }
    static void Block(BinaryWriter w, string key, ushort valueLen, ushort type, Action<BinaryWriter> body) {
        Align(w);
        long start = w.BaseStream.Position;
        w.Write((ushort)0); w.Write(valueLen); w.Write(type);
        foreach (char c in key) w.Write((ushort)c);
        w.Write((ushort)0);
        Align(w);
        if (body != null) body(w);
        long end = w.BaseStream.Position;
        w.BaseStream.Position = start; w.Write((ushort)(end - start)); w.BaseStream.Position = end;
    }
    public static string SetVersion(string exe, string product, string version) {
        ushort lang = 1033;
        var lib = LoadLibraryEx(exe, IntPtr.Zero, LOAD_LIBRARY_AS_DATAFILE);
        if (lib == IntPtr.Zero) throw new Exception("cannot open " + exe + ": " + Marshal.GetLastWin32Error());
        try { EnumResourceLanguages(lib, RT_VERSION, (IntPtr)1, (h, t, n, l, p) => { lang = l; return false; }, IntPtr.Zero); }
        finally { FreeLibrary(lib); }

        // numbers only: 0.1.93-dev.2 -> 0.1.93.2
        var parts = (System.Text.RegularExpressions.Regex.Replace(version, "[^0-9.]", "") + ".0.0.0").Split('.');
        ushort v0 = ushort.Parse(parts[0]), v1 = ushort.Parse(parts[1]), v2 = ushort.Parse(parts[2]), v3 = ushort.Parse(parts[3]);
        var strings = new[] {
            new[] { "CompanyName", product }, new[] { "FileDescription", product }, new[] { "FileVersion", version },
            new[] { "InternalName", product }, new[] { "LegalCopyright", "" }, new[] { "OriginalFilename", product + ".exe" },
            new[] { "ProductName", product }, new[] { "ProductVersion", version },
        };
        var ms = new MemoryStream();
        var w = new BinaryWriter(ms);
        Block(w, "VS_VERSION_INFO", 52, 0, b => {
            b.Write(0xFEEF04BDu); b.Write(0x00010000u);
            b.Write(((uint)v0 << 16) | v1); b.Write(((uint)v2 << 16) | v3);   // file version
            b.Write(((uint)v0 << 16) | v1); b.Write(((uint)v2 << 16) | v3);   // product version
            b.Write(0x3Fu); b.Write(0u); b.Write(0x40004u); b.Write(1u); b.Write(0u); b.Write(0u); b.Write(0u);
            Block(b, "StringFileInfo", 0, 1, sfi =>
                Block(sfi, "040904B0", 0, 1, tbl => {
                    foreach (var s in strings)
                        Block(tbl, s[0], (ushort)(s[1].Length + 1), 1, str => { foreach (char c in s[1]) str.Write((ushort)c); str.Write((ushort)0); });
                }));
            Block(b, "VarFileInfo", 0, 1, vfi => Block(vfi, "Translation", 4, 0, tr => { tr.Write((ushort)0x0409); tr.Write((ushort)0x04B0); }));
        });
        var data = ms.ToArray();
        var upd = BeginUpdateResource(exe, false);
        if (upd == IntPtr.Zero) throw new Exception("cannot edit " + exe + ": " + Marshal.GetLastWin32Error());
        if (!UpdateResource(upd, RT_VERSION, (IntPtr)1, lang, data, (uint)data.Length)) { EndUpdateResource(upd, true); throw new Exception("UpdateResource(version) failed: " + Marshal.GetLastWin32Error()); }
        if (!EndUpdateResource(upd, false)) throw new Exception("EndUpdateResource failed: " + Marshal.GetLastWin32Error());
        return product + " " + version;
    }
}
"@

$exePath = (Resolve-Path $Exe).Path
[ExeIcon]::Set($exePath, (Resolve-Path $Ico).Path)
if ($Product) { "version: " + [ExeIcon]::SetVersion($exePath, $Product, $Version) }
