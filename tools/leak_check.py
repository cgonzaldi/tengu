#!/usr/bin/env python3
"""Leak check for this public repository. Run it before every push: python3 tools/leak_check.py

It reads every tracked file, and every version of every file in the git history. It looks for secrets, private
addresses, local paths, observer fields, and terms from private lists. Those lists stay outside git, so the terms
are never published:

  ~/.config/cgonzaldi/leak-terms.txt   the author's list (or the path in CGONZALDI_LEAK_TERMS)
  .leak-terms                          terms for this project

Each holds one regular expression per line, and # starts a comment. If a list is missing the check fails.
With --public-only it skips the private lists, so it can run in GitHub Actions. That does not replace the full check
before a push.

Exit code: 0 clean, 1 something found, 2 could not check.
"""
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GENERIC = {
    "email address": r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b",
    "private address": r"\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}"
                       r"|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b",
    "local path": r"(?:/mnt/[a-z]/|/home/[a-z][\w-]*/|C:\\Users\\)",
    "access key": r"\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bAKIA[0-9A-Z]{16}\b|\b(?:sk|pk|xox[baprs])-[A-Za-z0-9-]{16,}\b",
    "private key": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "signed token": r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}",
    "private record": r"\b(?:WO|ST|PJ|LG|CU)-[0-9a-f]{12}\b|\btengu-data\.json\b",
    "observer field": r'"(?:recordedBy|observer|collector|identifiedBy|userId)"\s*:',
}
# Public in this repository: its own name, and council names from the Australian Bureau of Statistics.
ALLOWED = {"tengu", "knox", "mornington", "wyndham"}
BINARY = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".webm", ".mp4", ".pdf"}


def git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, check=True).stdout


def private_terms():
    lists = [Path(os.environ.get("CGONZALDI_LEAK_TERMS", Path.home() / ".config/cgonzaldi/leak-terms.txt")),
             ROOT / ".leak-terms"]
    terms = []
    for path in lists:
        if not path.is_file():
            print(f"STOP: private term list not found: {path.name}")
            return None
        terms += [line.strip() for line in path.read_text(encoding="utf-8").splitlines()
                  if line.strip() and not line.startswith("#")]
    return terms


def sources():
    for name in git("ls-files", "-z").decode().split("\0"):
        if name and (ROOT / name).is_file():
            yield name, "working copy", (ROOT / name).read_bytes()
    for line in git("rev-list", "--objects", "--all").decode().splitlines():
        object_id, _, name = line.partition(" ")
        if name and git("cat-file", "-t", object_id).strip() == b"blob":
            yield name, object_id[:8], git("cat-file", "blob", object_id)
    yield "commit messages", "history", git("log", "--all", "--format=%B")


def inside_number(text, match):
    """A private figure can turn up by chance inside a longer coordinate or record id."""
    around = text[max(0, match.start() - 1):match.start()] + text[match.end():match.end() + 1]
    return match.group().isdigit() and any(char.isalnum() or char == "-" for char in around)


def main():
    public_only = "--public-only" in sys.argv[1:]
    terms = [] if public_only else private_terms()
    if not terms and not public_only:
        return 2
    checks = {kind: re.compile(pattern) for kind, pattern in GENERIC.items()}
    if terms:
        checks["private term"] = re.compile("|".join(f"(?:{term})" for term in terms), re.I)
    found = set()
    unchecked = set()
    for name, version, raw in sources():
        if Path(name).suffix.lower() in BINARY:
            unchecked.add(name)
            continue
        text = f"{name}\n{raw.decode('utf-8', errors='ignore')}"
        for kind, pattern in checks.items():
            for match in pattern.finditer(text):
                if kind == "private term" and (match.group().lower() in ALLOWED or inside_number(text, match)):
                    continue
                if kind == "private record" and name in ("tools/leak_check.py", ".gitignore"):
                    continue
                if kind == "email address" and name == "commit messages" and (
                        match.group().endswith("@anthropic.com") or match.group() == "support@" + "github.com"):  # Claude and Dependabot
                    continue
                found.add((name, version, text.count("\n", 0, match.start()), kind))
    for name, version, line, kind in sorted(found):
        print(f"FOUND {name}:{line} ({version}): {kind}")
    for name in sorted(unchecked):
        print(f"CHECK BY EYE {name}")
    print(f"Leak check: {len(found)} found, {len(unchecked)} to check by eye")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
