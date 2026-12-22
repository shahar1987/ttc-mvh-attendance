#!/usr/bin/env python3
"""Reject obvious credentials and raw exports in tracked source. Never print matched values.

Firebase browser API keys are public configuration, not secrets. They are separately
restricted by the existing API-key restriction workflow and must not confer data access.
This is a best-effort check, not proof that no historical leak ever occurred.
"""
import pathlib
import re
import subprocess
import sys

BLOCKED_NAMES = re.compile(r"(^|/)(?:\.env(?:\.[^/]+)?|.*(?:service[-_]?account|credentials|private[-_]?key)\.(?:json|pem|key)|(?:players|attendance|users|paymentMappings|joinRequests)\.json|(?:backup-out|firestore-export)(?:/|$))", re.I)
EXAMPLE_ENV = re.compile(r"(^|/)\.env\.(?:example|sample|template)$", re.I)
TOKENS = {
    "private key": re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----"),
    "GitHub token": re.compile(r"(?:github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[A-Za-z0-9]{30,})"),
    "AI API secret": re.compile(r"(?:sk-ant-api[0-9]{2}-[A-Za-z0-9_-]{25,}|sk-proj-[A-Za-z0-9_-]{30,})"),
    "cloud access key": re.compile(r"(?:AKIA|ASIA)[A-Z0-9]{16}\b"),
    "credential JSON": re.compile(r'"(?:private_key|client_secret|refresh_token)"\s*:\s*"[^"\s]{18,}"'),
}
def scan(path, data):
    findings = []
    if BLOCKED_NAMES.search(path) and not EXAMPLE_ENV.search(path):
        findings.append((0, "sensitive filename"))
    if b"\x00" in data:
        return findings
    for i, line in enumerate(data.decode("utf-8", "replace").splitlines(), 1):
        for label, pat in TOKENS.items():
            if pat.search(line):
                findings.append((i, label))
    return findings

def main():
    root = pathlib.Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    paths = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).decode().split("\x00")
    problems = []
    for f in filter(None, paths):
        p = root / f
        if not p.is_file():
            continue
        for line, label in scan(f, p.read_bytes()):
            problems.append((f, line, label))
    for f, line, label in problems:
        print(f"ERROR: {f}:{line}: {label} (value withheld)")
    print(f"Secret guard: {len(problems)} issue(s); values never logged.")
    return bool(problems)

if __name__ == "__main__":
    sys.exit(main())
