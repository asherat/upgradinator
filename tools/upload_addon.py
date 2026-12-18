import json
import os
import sys
import urllib.error
import urllib.request
import uuid

API = "https://wow.curseforge.com/api"
USER_AGENT = "upgradinator-addon-upload"
REPOSITORY = "https://github.com/asherat/upgradinator"
RELATIONS = [
    {"slug": "questiedb", "type": "requiredDependency"},
    {"slug": "tradeskill-master", "type": "optionalDependency"},
]


def toc_field(toc_text, field):
    prefix = "## " + field + ":"
    for line in toc_text.splitlines():
        if line.startswith(prefix):
            return line[len(prefix):].strip()
    raise SystemExit("The addon's .toc has no " + field + " line.")


def game_version_name(interface):
    number = int(interface)
    return str(number // 10000) + "." + str(number // 100 % 100) + "." + str(number % 100)


def tag_problem(tag, version):
    if tag != "addon-v" + version:
        return "The tag " + tag + " doesn't match the addon's version " + version + "."
    return None


def upload_tag(environment, version):
    return environment.get("ADDON_TAG") or environment.get("GITHUB_REF_NAME") or "addon-v" + version


def pick_game_version(versions, version_types, name):
    matches = [version for version in versions if version["name"] == name]
    if len(matches) > 1:
        forever_types = {kind["id"] for kind in version_types if "forever" in kind["name"].lower()}
        matches = [version for version in matches if version["gameVersionTypeID"] in forever_types]
    if len(matches) != 1:
        raise SystemExit("CurseForge has " + str(len(matches)) + " Forever game versions named " + name + ".")
    return matches[0]["id"]


def file_metadata(version, game_version_id):
    return {
        "changelog": "Upgradinator " + version + ". What changed: " + REPOSITORY + "/commits/main/addons/Upgradinator",
        "changelogType": "markdown",
        "displayName": "Upgradinator " + version,
        "gameVersions": [game_version_id],
        "releaseType": "release",
        "relations": {"projects": RELATIONS},
    }


def multipart_body(boundary, metadata, file_name, content):
    head = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n" + json.dumps(metadata) + "\r\n"
    file_head = "--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + file_name + "\"\r\nContent-Type: application/zip\r\n\r\n"
    tail = "\r\n--" + boundary + "--\r\n"
    return head.encode("utf-8") + file_head.encode("utf-8") + content + tail.encode("utf-8")


def send(request):
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit("CurseForge answered " + str(error.code) + ": " + error.read().decode("utf-8", "replace"))


def get_json(path, token):
    return send(urllib.request.Request(API + path, headers={"X-Api-Token": token, "User-Agent": USER_AGENT}))


def main():
    token = os.environ["CF_API_KEY"]
    toc_text = open("addons/Upgradinator/Upgradinator.toc", encoding="utf-8").read()
    version = toc_field(toc_text, "Version")
    problem = tag_problem(upload_tag(os.environ, version), version)
    if problem is not None:
        raise SystemExit(problem)
    project_id = toc_field(toc_text, "X-Curse-Project-ID")
    name = game_version_name(toc_field(toc_text, "Interface"))
    game_version_id = pick_game_version(get_json("/game/versions", token), get_json("/game/version-types", token), name)
    file_name = "Upgradinator-" + version + ".zip"
    boundary = uuid.uuid4().hex
    body = multipart_body(boundary, file_metadata(version, game_version_id), file_name, open(file_name, "rb").read())
    headers = {"X-Api-Token": token, "User-Agent": USER_AGENT, "Content-Type": "multipart/form-data; boundary=" + boundary}
    answer = send(urllib.request.Request(API + "/projects/" + project_id + "/upload-file", data=body, headers=headers, method="POST"))
    print("Uploaded Upgradinator " + version + " for game version " + name + " as CurseForge file " + str(answer.get("id")) + ".")


if __name__ == "__main__":
    sys.exit(main())
