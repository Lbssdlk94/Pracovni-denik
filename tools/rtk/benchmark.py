"""Compare bytes needed to list recent commit IDs in order, never print subjects."""
import os
import subprocess
import sys


def run(*args):
    return subprocess.check_output(args, env={
        **os.environ, "NO_COLOR": "1", "RTK_TELEMETRY_DISABLED": "1",
        "GIT_PAGER": "cat", "LC_ALL": "C"
    })


def measure():
    head = run("git", "rev-parse", "HEAD").strip()
    ids = run("git", "rev-list", "-5", head).splitlines()
    raw = run("git", "log", "-5")
    variants = [("Git --oneline", run("git", "log", "-5", "--oneline"))]
    if sys.argv[1:] != ["--git-only"]:
        variants.append(("RTK", run("rtk", "git", "log", "-5")))
    if run("git", "rev-parse", "HEAD").strip() != head:
        sys.exit("HEAD changed, repeat benchmark")
    if len(set(i[:7] for i in ids)) != len(ids):
        sys.exit("Ambiguous commit prefixes")
    print(f"Commit {head[:12].decode()} · {len(ids)} posledních ID · git log {len(raw)} B")
    for label, data in variants:
        offset = 0
        for commit in ids:
            pos = data.find(commit[:7], offset)
            if pos == -1:
                sys.exit(f"{label} failed commit ID/order check")
            offset = pos + 7
        print(f"- {label} {len(data)} B · úspora {100 * (1 - len(data)/len(raw)):.1f} %")


if __name__ == "__main__":
    measure()
