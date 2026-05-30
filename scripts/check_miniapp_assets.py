#!/usr/bin/env python3
"""Mini App static asset guard: verify, snapshot prod files, restore when missing."""

from __future__ import annotations

import argparse
import os
import hashlib
import json
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MINIAPP_ROOT = ROOT / "app/web/static/miniapp"
TEMPLATE = ROOT / "templates/miniapp.html"
LOG_PATH = ROOT / "storage/logs/miniapp_assets.log"
SNAPSHOT_ROOT = ROOT / "storage/miniapp_snapshots"
SNAPSHOT_LATEST = SNAPSHOT_ROOT / "latest"
SNAPSHOT_KEEP = 48


def log(message: str, *, also_stdout: bool = False) -> None:
    line = f"{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')} {message}"
    LOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    with LOG_PATH.open("a", encoding="utf-8") as handle:
        handle.write(line + "\n")
    if also_stdout:
        print(line)


def referenced_assets() -> list[str]:
    if not TEMPLATE.is_file():
        raise FileNotFoundError(f"miniapp shell missing: {TEMPLATE}")
    text = TEMPLATE.read_text(encoding="utf-8")
    refs: list[str] = []
    seen: set[str] = set()
    for match in re.finditer(r'(?:src|href)="/static/miniapp/([^"?]+)', text):
        rel = match.group(1).split("?")[0]
        if rel not in seen:
            seen.add(rel)
            refs.append(rel)
    return refs


def git_tracked_miniapp_files() -> list[str]:
    result = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "app/web/static/miniapp/"],
        check=True,
        capture_output=True,
        text=True,
    )
    return [line.strip() for line in result.stdout.splitlines() if line.strip()]


def rel_to_git(rel: str) -> str:
    return f"app/web/static/miniapp/{rel}"


def git_has_path(rel_git_path: str) -> bool:
    result = subprocess.run(
        ["git", "-C", str(ROOT), "cat-file", "-e", f"HEAD:{rel_git_path}"],
        capture_output=True,
    )
    return result.returncode == 0


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def collect_drift() -> list[str]:
    drift: list[str] = []
    for rel in referenced_assets():
        rel_git = rel_to_git(rel)
        if not git_has_path(rel_git):
            continue
        path = MINIAPP_ROOT / rel
        if not path.is_file():
            continue
        disk = path.read_bytes()
        git_bytes = subprocess.check_output(
            ["git", "-C", str(ROOT), "show", f"HEAD:{rel_git}"],
        )
        if disk != git_bytes:
            drift.append(rel)
    return drift


def collect_missing() -> tuple[list[str], list[str]]:
    missing_refs: list[str] = []
    for rel in referenced_assets():
        path = MINIAPP_ROOT / rel
        if not path.is_file() or path.stat().st_size == 0:
            missing_refs.append(rel)

    missing_git: list[str] = []
    for rel_git in git_tracked_miniapp_files():
        path = ROOT / rel_git
        if not path.is_file() or path.stat().st_size == 0:
            missing_git.append(rel_git)

    return missing_refs, missing_git


def snapshot_dir_name() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")


def write_manifest(snapshot_dir: Path, files: dict[str, dict]) -> None:
    manifest = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "files": files,
    }
    snapshot_dir.joinpath("manifest.json").write_text(
        json.dumps(manifest, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )


def create_snapshot() -> Path:
    stamp = snapshot_dir_name()
    snapshot_dir = SNAPSHOT_ROOT / stamp
    files_dir = snapshot_dir / "files"
    files_dir.mkdir(parents=True, exist_ok=True)

    manifest_files: dict[str, dict] = {}
    copied = 0

    for rel in referenced_assets():
        src = MINIAPP_ROOT / rel
        if not src.is_file() or src.stat().st_size == 0:
            continue
        payload = src.read_bytes()
        dest = files_dir / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(payload)
        manifest_files[rel] = {
            "bytes": len(payload),
            "sha256": sha256_bytes(payload),
        }
        copied += 1

    write_manifest(snapshot_dir, manifest_files)

    if SNAPSHOT_LATEST.is_symlink() or SNAPSHOT_LATEST.exists():
        if SNAPSHOT_LATEST.is_symlink() or SNAPSHOT_LATEST.is_file():
            SNAPSHOT_LATEST.unlink()
        elif SNAPSHOT_LATEST.is_dir():
            shutil.rmtree(SNAPSHOT_LATEST)
    SNAPSHOT_LATEST.symlink_to(snapshot_dir.name)

    prune_old_snapshots()
    run_permissions_fix()
    log(f"SNAPSHOT {stamp} files={copied}", also_stdout=True)
    return snapshot_dir


def prune_old_snapshots() -> None:
    if not SNAPSHOT_ROOT.is_dir():
        return
    dirs = sorted(
        [
            p
            for p in SNAPSHOT_ROOT.iterdir()
            if p.is_dir() and p.name not in {"latest"} and re.fullmatch(r"\d{8}T\d{6}Z", p.name)
        ],
        key=lambda p: p.name,
        reverse=True,
    )
    for old in dirs[SNAPSHOT_KEEP:]:
        shutil.rmtree(old, ignore_errors=True)
        log(f"SNAPSHOT prune removed {old.name}")


def latest_snapshot_file(rel: str) -> Path | None:
    candidate = SNAPSHOT_LATEST / "files" / rel
    if candidate.is_file() and candidate.stat().st_size > 0:
        return candidate
    return None


def restore_bytes(rel_git_path: str, payload: bytes, source: str) -> None:
    target = ROOT / rel_git_path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(payload)
    log(
        f"RESTORED {rel_git_path} from {source} ({len(payload)} bytes)",
        also_stdout=True,
    )


def restore_missing_file(rel_git_path: str) -> str:
    rel = rel_git_path.removeprefix("app/web/static/miniapp/")
    snap = latest_snapshot_file(rel)
    if snap is not None:
        restore_bytes(rel_git_path, snap.read_bytes(), f"snapshot:{SNAPSHOT_LATEST.name}")
        return "snapshot"

    if git_has_path(rel_git_path):
        payload = subprocess.check_output(
            ["git", "-C", str(ROOT), "show", f"HEAD:{rel_git_path}"],
        )
        log(
            f"WARN restoring {rel_git_path}: no snapshot, using git HEAD",
            also_stdout=True,
        )
        restore_bytes(rel_git_path, payload, "git HEAD")
        return "git"

    raise FileNotFoundError(f"cannot restore {rel_git_path}: no snapshot or git object")


def run_permissions_fix() -> None:
    script = ROOT / "scripts/ensure_miniapp_permissions.sh"
    if not script.is_file():
        return
    cmd = ["/bin/bash", str(script)]
    if os.geteuid() != 0:
        cmd = ["sudo", *cmd]
    subprocess.run(cmd, check=False)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fix", action="store_true", help="restore missing files (snapshot first, then git)")
    parser.add_argument("--snapshot", action="store_true", help="save referenced miniapp files to storage snapshot")
    parser.add_argument(
        "--report-drift",
        action="store_true",
        help="list referenced files that differ from git HEAD",
    )
    parser.add_argument("--quiet", action="store_true", help="only print on action or failure")
    args = parser.parse_args()

    if args.snapshot:
        create_snapshot()
        if not args.quiet:
            log("miniapp_assets: snapshot OK")
        return 0

    if args.report_drift:
        drift = collect_drift()
        if drift:
            log(f"miniapp_assets: drift={len(drift)}", also_stdout=True)
            for rel in drift:
                log(f"DRIFT {rel}", also_stdout=True)
            return 2
        if not args.quiet:
            log("miniapp_assets: no drift")
        return 0

    missing_refs, missing_git = collect_missing()
    restored: list[str] = []

    if args.fix and missing_git:
        for rel_git in missing_git:
            restore_missing_file(rel_git)
            restored.append(rel_git)
        run_permissions_fix()
        missing_refs, missing_git = collect_missing()

    if missing_refs or missing_git or restored:
        summary = (
            f"miniapp_assets: missing_refs={len(missing_refs)} "
            f"missing_git={len(missing_git)} restored={len(restored)}"
        )
        log(summary, also_stdout=not args.quiet or bool(missing_refs or missing_git or restored))
        for rel in missing_refs:
            log(f"MISSING ref {rel}", also_stdout=not args.quiet)
        for rel_git in missing_git:
            log(f"MISSING git {rel_git}", also_stdout=not args.quiet)
    elif not args.quiet:
        log("miniapp_assets: OK")

    if missing_refs or missing_git:
        return 1
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        log(f"ERROR {exc}", also_stdout=True)
        raise
