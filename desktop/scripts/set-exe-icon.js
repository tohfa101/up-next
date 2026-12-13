// Stamps the app icon and version info onto the Windows .exe without needing Wine.
// Used by `npm run dist` when building on Linux or macOS. Usage: node scripts/set-exe-icon.js
"use strict";
const fs = require("fs");
const path = require("path");
const ResEdit = require("resedit");
const PELibrary = require("pe-library");

const root = path.join(__dirname, "..");
const pkg = require(path.join(root, "package.json"));
const exePath = path.join(root, "dist", "win-unpacked", `${pkg.build.productName}.exe`);

const exe = PELibrary.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(exe);

const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, "build", "icon.ico")));
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map(i => i.data));

const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = pkg.version.split(".").map(Number);
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
vi.setStringValues({ lang: 1033, codepage: 1200 }, {
  FileDescription: pkg.build.productName,
  ProductName: pkg.build.productName,
  CompanyName: pkg.author,
  OriginalFilename: `${pkg.build.productName}.exe`,
  InternalName: pkg.build.productName,
  LegalCopyright: `MIT, ${pkg.author}`
});
vi.outputToResourceEntries(res.entries);

res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log("Icon and version info set on", exePath);
