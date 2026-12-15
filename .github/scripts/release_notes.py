import re
import sys
from pathlib import Path


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: release_notes.py <output-file>")

    output = Path(sys.argv[1])
    root = Path(__file__).resolve().parents[2]

    pyproject = (root / "pyproject.toml").read_text(encoding="utf-8")
    version_match = re.search(r'^version\s*=\s*"([^"]+)"', pyproject, re.MULTILINE)
    if not version_match:
        raise SystemExit("version not found in pyproject.toml")
    version = version_match.group(1)

    lines = (root / "README.md").read_text(encoding="utf-8").splitlines()
    head = f"- {version}:"
    start = next((i for i, line in enumerate(lines) if line.startswith(head)), None)
    if start is None:
        raise SystemExit(f"release notes for {version} not found in README.md")

    first = lines[start][len(head):].strip()
    notes = [first] if first else []
    for line in lines[start + 1:]:
        if not line.strip() or line.startswith(("- ", "#")):
            break
        text = line.strip().lstrip("-").strip()
        if text:
            notes.append(text)

    if not notes:
        raise SystemExit(f"release notes for {version} are empty in README.md")

    output.write_text("\n".join(notes) + "\n", encoding="utf-8")
    print(f"release notes for {version}:")
    print("\n".join(notes))


if __name__ == "__main__":
    main()
