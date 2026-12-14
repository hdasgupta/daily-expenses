import shutil
from pathlib import Path

# Run from the daily-expenses-master root (or set REPO_ROOT to your path)
REPO_ROOT = Path(__file__).resolve().parent

UNNECESSARY_DIRS = [
    REPO_ROOT / "frontend" / "src" / "pages" / "backend",
    REPO_ROOT / "frontend" / "src" / "pages" / "frontend",
]

UNNECESSARY_FILES = [
    REPO_ROOT / "frontend" / "src" / "pages" / "README.md",
    REPO_ROOT / "frontend" / "src" / "pages" / "REQUIREMENTS.md",
    REPO_ROOT / "frontend" / "src" / "pages" / "package.json",
    REPO_ROOT / "frontend" / "src" / "pages" / "package-lock.json",
    REPO_ROOT / "frontend" / "public" / "favicon.svg",
]


def remove_unreferenced(dry_run: bool = False) -> None:
    removed_count = 0

    for dir_path in UNNECESSARY_DIRS:
        if dir_path.exists() and dir_path.is_dir():
            print(f"{'[DRY RUN] Would remove dir:' if dry_run else 'Removing dir:'} {dir_path.relative_to(REPO_ROOT)}")
            if not dry_run:
                shutil.rmtree(dir_path)
            removed_count += 1

    for file_path in UNNECESSARY_FILES:
        if file_path.exists() and file_path.is_file():
            print(f"{'[DRY RUN] Would remove file:' if dry_run else 'Removing file:'} {file_path.relative_to(REPO_ROOT)}")
            if not dry_run:
                file_path.unlink()
            removed_count += 1

    if removed_count == 0:
        print("No unnecessary or unreferenced files found.")
    else:
        print(f"Done. {'Would remove' if dry_run else 'Removed'} {removed_count} item(s).")


if __name__ == "__main__":
    # Change dry_run=True to preview without deleting
    remove_unreferenced(dry_run=False)
