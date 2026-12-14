#!/usr/bin/env python3
"""Find and delete unnecessary junk files and unreferenced source files from the codebase."""

import argparse
import os
import re
import shutil
from pathlib import Path

SKIP_DIRS = {".git", "node_modules"}
BUILD_DIRS = {"dist", "build", ".gradle", "__pycache__", ".vite"}
JUNK_EXTS = {".patch", ".orig", ".rej", ".bak", ".tmp", ".swp", ".swo", ".pyc", ".log", ".save"}
JUNK_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}
CODE_EXTS = {".js", ".jsx", ".mjs", ".cjs", ".css", ".json"}

IMPORT_RE = re.compile(
    r"""(?:"""
    r"""import\s+['"]([^'"]+)['"]"""
    r"""|import\s+[^;'"]+?\s+from\s+['"]([^'"]+)['"]"""
    r"""|export\s+[^;'"]+?\s+from\s+['"]([^'"]+)['"]"""
    r"""|require\(\s*['"]([^'"]+)['"]\s*\)"""
    r"""|import\(\s*['"]([^'"]+)['"]\s*\)"""
    r"""|@import\s+(?:url\(\s*)?['"]([^'"]+)['"]"""
    r"""|new\s+URL\(\s*['"]([^'"]+)['"]"""
    r""")"""
)

# Strip JS/CSS comments before scanning for imports so commented-out imports don't count as live refs.
COMMENT_RE = re.compile(r"//[^\n]*|/\*[\s\S]*?\*/")


def resolve_import(src_file: Path, spec: str) -> Path | None:
    if not spec or not spec.startswith("."):
        return None
    base = (src_file.parent / spec).resolve()
    candidates = [
        base,
        Path(f"{base}.js"),
        Path(f"{base}.jsx"),
        Path(f"{base}.mjs"),
        Path(f"{base}.cjs"),
        Path(f"{base}.json"),
        Path(f"{base}.css"),
        base / "index.js",
        base / "index.jsx",
        base / "index.mjs",
    ]
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return None


def find_unreferenced_in_tree(
    src_dir: Path,
    entrypoints: list[Path],
    extra_scan_files: list[Path] | None = None,
) -> list[Path]:
    if not src_dir.is_dir():
        return []

    all_files = {
        p.resolve()
        for p in src_dir.rglob("*")
        if p.is_file() and p.suffix.lower() in CODE_EXTS
    }
    visited: set[Path] = set()
    queue: list[Path] = [e.resolve() for e in entrypoints if e.resolve().is_file()]

    # Seed any imports from outside src_dir (e.g., backend/api, backend/scripts, backend/test, index.html)
    for extra in extra_scan_files or []:
        if not extra.is_file():
            continue
        text = COMMENT_RE.sub("", extra.read_text(encoding="utf-8", errors="ignore"))
        for m in IMPORT_RE.finditer(text):
            spec = next((g for g in m.groups() if g), None)
            target = resolve_import(extra.resolve(), spec) if spec else None
            if target and target in all_files:
                queue.append(target)

    while queue:
        cur = queue.pop(0)
        if cur in visited or not cur.is_file():
            continue
        visited.add(cur)

        raw = cur.read_text(encoding="utf-8", errors="ignore")
        cleaned = COMMENT_RE.sub("", raw)

        for m in IMPORT_RE.finditer(cleaned):
            spec = next((g for g in m.groups() if g), None)
            if not spec:
                continue
            target = resolve_import(cur, spec)
            if target and target not in visited:
                queue.append(target)

        # Catch dynamic filename references (e.g. worker_threads loading "pdfWorker.js")
        for f in all_files:
            if f not in visited and (f'"{f.name}"' in cleaned or f"'{f.name}'" in cleaned):
                queue.append(f)

    return sorted(all_files - visited)


def find_unnecessary(root: Path, include_builds: bool = False):
    files_to_remove: set[Path] = set()
    dirs_to_remove: list[Path] = []

    # 1. Junk / backup / patch files anywhere in the repo
    for dirpath, dirnames, filenames in os.walk(root):
        current = Path(dirpath)
        kept_dirs = []
        for d in dirnames:
            if d in SKIP_DIRS:
                continue
            if include_builds and d in BUILD_DIRS:
                dirs_to_remove.append(current / d)
                continue
            kept_dirs.append(d)
        dirnames[:] = kept_dirs

        for fname in filenames:
            fpath = current / fname
            if (
                fpath.suffix.lower() in JUNK_EXTS
                or fname in JUNK_NAMES
                or fname.endswith("~")
            ):
                files_to_remove.add(fpath.resolve())

    # 2. Unreferenced frontend source files (not reachable from frontend/src/main.jsx)
    fe_unref = find_unreferenced_in_tree(
        root / "frontend/src",
        entrypoints=[root / "frontend/src/main.jsx"],
        extra_scan_files=[root / "frontend/index.html", root / "frontend/vite.config.js"],
    )
    files_to_remove.update(fe_unref)

    # 3. Unreferenced backend source files (not reachable from server, api handlers, scripts, or tests)
    be_extra = [
        *(root / "backend/api").glob("*.js"),
        *(root / "backend/scripts").glob("*.js"),
        *(root / "backend/test").glob("*.js"),
    ]
    be_unref = find_unreferenced_in_tree(
        root / "backend/src",
        entrypoints=[root / "backend/src/server.js"],
        extra_scan_files=be_extra,
    )
    files_to_remove.update(be_unref)

    return sorted(files_to_remove), sorted(dirs_to_remove)


def remove_empty_dirs(root: Path, apply: bool) -> list[Path]:
    removed = []
    for dirpath, _, _ in os.walk(root, topdown=False):
        p = Path(dirpath)
        if p == root or any(part in SKIP_DIRS for part in p.parts):
            continue
        try:
            if not any(p.iterdir()):
                removed.append(p)
                if apply:
                    p.rmdir()
        except OSError:
            pass
    return removed


def main():
    parser = argparse.ArgumentParser(
        description="Delete unnecessary junk files and unreferenced source files from the codebase."
    )
    parser.add_argument("root", nargs="?", default=".", help="Project root directory")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Delete matched files (omit for dry-run preview)",
    )
    parser.add_argument(
        "--include-builds",
        action="store_true",
        help="Also delete build/cache folders (dist, build, .gradle, .vite, __pycache__)",
    )
    args = parser.parse_args()

    root = Path(args.root).resolve()
    files, dirs = find_unnecessary(root, include_builds=args.include_builds)

    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] Scanning: {root}")
    print(f"Matched {len(files)} file(s) and {len(dirs)} build dir(s).\n")

    for f in files:
        print(f"  FILE: {f.relative_to(root)}")
        if args.apply:
            f.unlink(missing_ok=True)

    for d in dirs:
        print(f"  DIR : {d.relative_to(root)}/")
        if args.apply:
            shutil.rmtree(d, ignore_errors=True)

    for ed in remove_empty_dirs(root, apply=args.apply):
        print(f"  EMPTY DIR: {ed.relative_to(root)}/")

    if not args.apply and (files or dirs):
        print("\nRun with --apply to delete these files.")


if __name__ == "__main__":
    main()
