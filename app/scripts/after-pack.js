// electron-builder afterPack hook: the Focus icon and name (version passport: Task Manager, Explorer) go into Focus.exe.
// electron-builder's own exe editing is off (signAndEditExecutable: false), so the system API does it (set-exe-icon.ps1).
const { execFileSync } = require("child_process");
const path = require("path");

exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== "win32") return;
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`);
  const ico = path.join(__dirname, "..", "build-res", "icon.ico");
  const { productName, version } = ctx.packager.appInfo;
  const out = execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "set-exe-icon.ps1"),
    "-Exe", exe, "-Ico", ico, "-Product", productName, "-Version", version], { encoding: "utf8" });
  console.log(`  • exe icon and name: ${out.trim().replace(/\r?\n/g, "; ")}`);
};
