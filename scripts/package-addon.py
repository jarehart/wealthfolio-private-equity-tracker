"""Package a built standalone add-on for Wealthfolio's install-from-file workflow."""

import hashlib
import json
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile, ZipInfo

SDK_TARGET = "3.14.1"

# Review every capability used by these add-ons.
RELEASE_PERMISSIONS = {
    "accounts": {"getAll"},
    "activities": {"searchCashActivities"},
    "alternative-assets": {"getAll"},
    "spending": {"getContext", "getCategories"},
}
HOST_MODULES = {"react", "@wealthfolio/ui"}
BUNDLED_LIBRARIES = {
    "zod": ("zod", "MIT"),
    "papaparse": ("papaparse", "MIT"),
    "pdfjs-dist": ("PDF.js", "Apache-2.0"),
}


def write_zip(output, contents):
    if len(contents) > 256 or any(len(data) > 5 * 1024**2 for _, data in contents):
        raise ValueError("An entry exceeds the Wealthfolio ZIP limits.")
    if sum(len(data) for _, data in contents) > 25 * 1024**2:
        raise ValueError("The unpacked add-on exceeds the Wealthfolio ZIP limit.")
    temporary = output.with_suffix(".tmp")
    with ZipFile(temporary, "w", compression=ZIP_STORED) as archive:
        for name, data in sorted(contents):
            entry = ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    with ZipFile(temporary) as archive:
        if archive.testzip() is not None:
            raise ValueError("The add-on archive did not pass its integrity check.")
    temporary.replace(output)


def installed_bundle(root):
    manifest_path = root / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    package = json.loads((root / "package.json").read_text())
    if manifest["sdkVersion"] != SDK_TARGET or manifest["minWealthfolioVersion"] != SDK_TARGET:
        raise ValueError("The manifest compatibility version has not been verified for release.")
    if manifest["version"] != package["version"] or manifest["main"] != "dist/addon.js":
        raise ValueError("The manifest version or entry point does not match the package.")
    if "network" in manifest or not set(manifest.get("hostDependencies", {})) <= HOST_MODULES:
        raise ValueError("Unexpected network configuration or host module.")
    for permission in manifest["permissions"]:
        functions = set(permission["functions"])
        if not functions or not functions <= RELEASE_PERMISSIONS.get(permission["category"], set()):
            raise ValueError(f"Unreviewed manifest permission: {permission['category']}")

    required_files = ("dist/addon.js", "dist/addon.css")
    if "pdfjs-dist" in package["dependencies"]:
        required_files += ("dist/pdf-engine.js",)
    dist = root / "dist"
    javascript_and_css = sorted(
        path.relative_to(root).as_posix() for path in dist.rglob("*")
        if path.is_file() and path.suffix in {".js", ".css", ".mjs", ".map"}
    )
    if javascript_and_css != sorted(required_files):
        raise ValueError("Unexpected or missing built runtime modules.")
    licenses = [
        (f"assets/licenses/{name}.txt", (root / "node_modules" / name / "LICENSE").read_bytes())
        for name in BUNDLED_LIBRARIES if name in package["dependencies"]
    ]
    files = [(name, (root / name).read_bytes()) for name in ("manifest.json", *required_files)]
    files += [
        ("assets/LICENSE.txt", (root / "LICENSE").read_bytes()),
        ("assets/THIRD_PARTY_NOTICES.md", (root / "THIRD_PARTY_NOTICES.md").read_bytes()),
        *licenses,
    ]
    output = dist / f"{manifest['id']}-{manifest['version']}.zip"
    write_zip(output, files)
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    (dist / "SHA256SUMS").write_text(f"{digest}  {output.name}\n", encoding="utf-8")
    return output


if __name__ == "__main__":
    print(installed_bundle(Path(__file__).resolve().parent.parent))
