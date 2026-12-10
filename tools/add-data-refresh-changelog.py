import datetime
import re
import sys
from pathlib import Path

CHANGELOG = Path(__file__).resolve().parent.parent / "CHANGELOG.md"
NEWEST_ENTRY = re.compile(r"^## v\d", re.MULTILINE)
FIRST_SECTION = re.compile(r"^## ", re.MULTILINE)


def entry_position(text):
    for heading in (NEWEST_ENTRY, FIRST_SECTION):
        match = heading.search(text)
        if match is not None:
            return match.start()
    return len(text)


def with_refresh_entry(text, version, today):
    if version.startswith("0."):
        return text
    entry = "## v" + version + " — " + today + "\n\n- Game data refreshed from the Battle.net API and the wowsims database.\n\n"
    position = entry_position(text)
    return text[:position] + entry + text[position:]


def main():
    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    text = CHANGELOG.read_text(encoding="utf-8")
    CHANGELOG.write_text(with_refresh_entry(text, sys.argv[1], today), encoding="utf-8")


if __name__ == "__main__":
    main()
