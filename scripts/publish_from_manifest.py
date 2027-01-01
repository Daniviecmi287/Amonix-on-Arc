#!/usr/bin/env python3
"""Synchronize manifest-allowlisted files into the public destination tree.

- Copies only allowlisted files (modified files are overwritten, unchanged files are left alone).
- Removes files this pipeline published earlier and that left the manifest (never anything else).
- Records the SHA-256 of every published file in PUBLISH_STATE.json and refuses to overwrite or delete
  a managed file whose content no longer matches (an unexpected manual edit).
Usage: publish_from_manifest.py MANIFEST DEST_ROOT
"""
from __future__ import annotations
import hashlib
import json
import sys
from pathlib import Path

ALLOWED_KINDS = {"docs", "reused", "demo", "asset", "config"}
KIND_SOURCE_PREFIXES = {
    "reused": ("src/",),
    "asset": ("public/",),
    "docs": ("public-showcase/",),
    "demo": ("public-showcase/",),
    "config": ("public-showcase/",),
}
STATE_FILE = "PUBLISH_STATE.json"
UNMANAGED = {STATE_FILE, "DEVELOPMENT_STATUS.md"}


def refuse(message: str) -> None:
    print(message, file=sys.stderr)
    raise SystemExit(1)


def safe_rel(path: str) -> Path:
    rel = Path(path)
    if rel.is_absolute() or ".." in rel.parts or rel.as_posix().startswith("/"):
        refuse(f"Refusing unsafe path: {path!r}")
    return rel


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_manifest(path: Path) -> list[tuple[str, str, str]]:
    rows: list[tuple[str, str, str]] = []
    seen_dest: set[str] = set()
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) != 3:
            refuse(f"Invalid manifest line: {raw!r}")
        kind, source, dest = parts
        if kind not in ALLOWED_KINDS:
            refuse(f"Unknown kind {kind!r}")
        if not source.startswith(KIND_SOURCE_PREFIXES[kind]):
            refuse(f"Kind {kind} source is outside allowed prefixes: {source}")
        dest_posix = dest.replace("\\", "/")
        if dest_posix == ".git" or dest_posix.startswith(".git/") or dest_posix in UNMANAGED:
            refuse(f"Refusing reserved destination: {dest}")
        if dest in seen_dest:
            refuse(f"Duplicate destination: {dest}")
        seen_dest.add(dest)
        rows.append((kind, source, dest))
    if not rows:
        refuse("Manifest is empty.")
    return rows


def assert_inside(resolved: Path, root: Path, label: str) -> None:
    try:
        resolved.relative_to(root)
    except ValueError:
        refuse(f"{label} is outside the allowed directory.")


def previous_state(dest_root: Path) -> dict[str, str]:
    state_path = dest_root / STATE_FILE
    if state_path.is_file():
        data = json.loads(state_path.read_text(encoding="utf-8"))
        return dict(data.get("files", {}))
    # Bootstrap: files listed by the manifest previously published here are trusted as managed.
    old = dest_root / "PUBLISH_MANIFEST"
    state: dict[str, str] = {}
    if old.is_file():
        for raw in old.read_text(encoding="utf-8").splitlines():
            line = raw.strip()
            parts = line.split("\t")
            if line and not line.startswith("#") and len(parts) == 3:
                target = dest_root / safe_rel(parts[2])
                if target.is_file() and not target.is_symlink():
                    state[parts[2]] = sha(target.read_bytes())
    return state


def main() -> None:
    if len(sys.argv) != 3:
        refuse("Usage: publish_from_manifest.py MANIFEST DEST_ROOT")
    manifest_path = Path(sys.argv[1])
    dest_root = Path(sys.argv[2]).resolve()
    repo_root = Path.cwd().resolve()
    if not manifest_path.is_file():
        refuse("Manifest not found.")
    if not dest_root.is_dir():
        refuse("Destination root not found.")
    rows = load_manifest(manifest_path)
    state = previous_state(dest_root)
    wanted = {dest for _, _, dest in rows}

    # 1. Detect manual edits to managed files before touching anything.
    edited = []
    for dest, digest in state.items():
        target = dest_root / safe_rel(dest)
        if target.is_symlink():
            refuse(f"Refusing symlink destination: {dest}")
        if target.is_file() and sha(target.read_bytes()) != digest:
            edited.append(dest)
    if edited:
        print("Managed public files were edited outside the pipeline:", file=sys.stderr)
        for dest in edited[:20]:
            print(f"  {dest}", file=sys.stderr)
        refuse("Aborting without changes. Revert those edits in the public repository, or remove them from PUBLISH_STATE.json deliberately.")

    # 2. Copy allowlisted sources.
    new_state: dict[str, str] = {}
    written = 0
    for kind, source, dest in rows:
        src = repo_root / safe_rel(source)
        dst = dest_root / safe_rel(dest)
        if src.is_symlink() or dst.is_symlink():
            refuse(f"Refusing symlink: {source}")
        if not src.is_file():
            refuse(f"Missing allowlisted source: {source}")
        src_resolved = src.resolve()
        assert_inside(src_resolved, repo_root, "source")
        assert_inside(src_resolved, (repo_root / KIND_SOURCE_PREFIXES[kind][0].rstrip("/")).resolve(), "source")
        data = src_resolved.read_bytes()
        new_state[dest] = sha(data)
        if dst.is_file() and sha(dst.read_bytes()) == new_state[dest]:
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(data)
        written += 1

    # 3. Remove previously managed files that left the manifest (and only those).
    removed = 0
    for dest in sorted(set(state) - wanted):
        target = dest_root / safe_rel(dest)
        if target.is_file():
            target.unlink()
            removed += 1
            parent = target.parent
            while parent != dest_root and parent.is_dir() and not any(parent.iterdir()):
                parent.rmdir()
                parent = parent.parent

    # 4. Record state (stable ordering; no timestamps).
    body = json.dumps({"files": dict(sorted(new_state.items()))}, indent=1, sort_keys=True) + "\n"
    state_path = dest_root / STATE_FILE
    if not state_path.is_file() or state_path.read_text(encoding="utf-8") != body:
        state_path.write_text(body, encoding="utf-8")
    print(f"Managed files: {len(rows)}; written: {written}; removed: {removed}.")


if __name__ == "__main__":
    main()
