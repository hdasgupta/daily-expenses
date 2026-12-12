#!/usr/bin/env python3
"""Remove unnecessary patch, backup, temp, and OS junk files from the codebase."""

import argparse
import os
import shutil
from pathlib import Path

SKIP_DIRS = {".git", "node_modules"}
BUILD_DIRS = {"dist", "build", ".gradle", "__pycache__", ".vite"}
JUNK_EXTS = {".patch", ".orig", ".rej", ".bak", ".tmp", ".swp", ".swo", ".pyc", ".log"}
JUNK_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}


def find_unnecessary(root: Path, include_builds: bool = False):
    files_to_remove = []
    dirs_to_remove = []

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
                files_to_remove.append(fpath)

    return sorted(files_to_remove), sorted(dirs_to_remove)


def remove_empty_dirs(root: Path, apply: bool) -> list[Path]:
    removed = []
    for dirpath, dirnames, filenames in os.walk(root, topdown=False):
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
    parser = argparse.ArgumentParser(description="Clean unnecessary files from codebase.")
    parser.add_argument("root", nargs="?", default=".", help="Project root directory")
    parser.add_argument("--apply", action="store_true", help="Actually delete matched files/dirs")
    parser.add_argument(
        "--include-builds",
        action="store_true",
        help="Also remove build/cache folders (dist, build, .gradle, .vite, __pycache__)",
    )
    args = parser.parse_args()

    root = Path(args.root).resolve()
    files, dirs = find_unnecessary(root, include_builds=args.include_builds)

    mode = "APPLY" if args.apply else "DRY-RUN"
    print(f"[{mode}] Scanning: {root}")
    print(f"Found {len(files)} unnecessary file(s) and {len(dirs)} build dir(s).\n")

    for f in files:
        print(f"  FILE: {f.relative_to(root)}")
        if args.apply:
            f.unlink(missing_ok=True)

    for d in dirs:
        print(f"  DIR : {d.relative_to(root)}/")
        if args.apply:
            shutil.rmtree(d, ignore_errors=True)

    empty_dirs = remove_empty_dirs(root, apply=args.apply)
    for ed in empty_dirs:
        print(f"  EMPTY DIR: {ed.relative_to(root)}/")

    if not args.apply and (files or dirs):
        print("\nRun again with --apply to delete these items.")


if __name__ == "__main__":
    main()
