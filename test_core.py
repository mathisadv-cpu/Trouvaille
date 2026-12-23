"""Tests hors ligne : py -m unittest"""
import hashlib
import io
import json
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

os.environ["TROUVAILLE_HOME"] = tempfile.mkdtemp()
import core  # noqa: E402

NOW = datetime(2026, 12, 22, tzinfo=timezone.utc)


def repo(name="x", desc="", topics=(), stars=1000, lang="Python", pushed="2026-12-20T00:00:00Z"):
    return {"id": "a/" + name, "owner": "a", "name": name, "avatar": "", "desc": desc, "stars": stars, "lang": lang,
            "topics": list(topics), "created": "2026-01-01T00:00:00Z", "pushed": pushed, "license": "MIT"}


class Fake:
    """Faux GitHub : un arbre de fichiers et leurs contenus."""
    def __init__(self, files):
        self.files = files
        self.entries = [{"path": p, "type": "blob", "mode": "100644", "size": len(c),
                         "sha": hashlib.sha1(b"blob %d\0" % len(c) + c).hexdigest()} for p, c in files.items()]

    def fetch(self, url, limit=0, patience=0):
        if "/git/trees/" in url:
            return json.dumps({"tree": self.entries}).encode()
        return self.files[url.split("/HEAD/")[1]]


class Ranking(unittest.TestCase):
    def test_kinds(self):
        for r, kind in [(repo("skills"), "skill"), (repo("context7-mcp"), "mcp"),
                        (repo("mem", topics=["claude-code-plugin"]), "plugin"),
                        (repo("fast", "llama.cpp fork"), "local"), (repo("n8n", topics=["mcp-server"]), "tool")]:
            self.assertEqual(core.classify(r), kind, r["name"])

    def test_hardware(self):
        nv, amd = repo("a", "Qwen4 engine for CUDA"), repo("a", "Qwen4 engine for AMD Vulkan")
        self.assertLess(core.rate(nv, "amd", NOW)["score"], core.rate(amd, "amd", NOW)["score"] - 15)
        self.assertGreater(core.rate(nv, "nvidia", NOW)["score"], core.rate(nv, "amd", NOW)["score"])
        self.assertTrue(core.rate(repo("m", "MLX for Apple Silicon"), "amd", NOW)["bad"])

    def test_bounds(self):
        for stars in (0, 10**7):
            for pushed in ("2015-01-01T00:00:00Z", "2026-12-22T00:00:00Z"):
                self.assertTrue(0 <= core.rate(repo(stars=stars, pushed=pushed), "amd", NOW)["score"] <= 100)


class Gpu(unittest.TestCase):
    def brands(self, r):
        return {b for b, v in core.rate(r, "amd", NOW)["gpu"].items() if v}

    def test_brands(self):
        for r, want in [(repo("a", "LLM engine", ["cuda"]), {"nvidia"}), (repo("a", "LLM on ROCm"), {"amd"}),
                        (repo("a", "Vulkan LLM engine"), {"nvidia", "amd"}), (repo("a", "LLM gateway for NVIDIA NIM"), set()),
                        (repo("a", "Claude skills"), set()), ({**repo(), "id": "vosen/ZLUDA", "desc": "CUDA on non-NVIDIA GPUs"}, {"amd"}),
                        ({**repo(), "id": "ggml-org/llama.cpp"}, {"nvidia", "amd"})]:
            self.assertEqual(self.brands(r), want, r["desc"])

    def test_score_ignores_my_card(self):
        r = repo("a", "Fast LLM engine for CUDA")
        self.assertEqual(core.rate(r, "amd", NOW)["gpu"], core.rate(r, "nvidia", NOW)["gpu"])

    def test_catalogue_merge(self):
        core.save("catalogue.json", {"updated": 1, "warning": None, "repos": [repo("one", "Claude skill")]})
        core.save("gpu.json", {"updated": 2, "warning": None, "repos": [
            repo("one"), repo("tuner", "Radeon tuner"), repo("eng", "llama.cpp for CUDA"), repo("off", "LLM and NVIDIA NIM")]})
        out = {r["name"]: r.get("gpu_only") for r in core.catalogue()["repos"]}
        self.assertEqual(out, {"one": None, "tuner": True, "eng": False})


class Install(unittest.TestCase):
    def use(self, files):
        core._trees.clear()
        fake = Fake(files)
        p = mock.patch.object(core, "fetch", fake.fetch)
        p.start()
        self.addCleanup(p.stop)
        return fake

    def test_cycle(self):
        self.use({"skills/demo/SKILL.md": b"v1", "skills/demo/s/run.py": b"x", ".cursor/skills/demo/SKILL.md": b"copy"})
        d = core.details("a/b")
        self.assertEqual([(s["name"], s["count"], s["scripts"]) for s in d["skills"]], [("demo", 2, 1)])
        core.install("a/b", ["demo"], "claude")
        dest = core.TARGETS["claude"] / "demo"
        self.assertEqual((dest / "SKILL.md").read_bytes(), b"v1")
        self.assertTrue((dest / "s/run.py").exists())
        self.assertEqual(core.details("a/b")["skills"][0]["installed"], ["claude"])
        core.install("a/b", ["demo"], "claude")  # mise à jour
        core.uninstall("demo", "claude")
        self.assertFalse(dest.exists())
        self.assertEqual(len(list((core.DATA / "corbeille").iterdir())), 2)

    def test_keeps_foreign_skill(self):
        self.use({"mine/SKILL.md": b"new"})
        d = core.TARGETS["qwen"] / "mine"
        d.mkdir(parents=True)
        (d / "SKILL.md").write_bytes(b"old")
        with self.assertRaises(core.AppError):
            core.install("a/b", ["mine"], "qwen")
        with self.assertRaises(core.AppError):
            core.uninstall("mine", "qwen")
        self.assertEqual((d / "SKILL.md").read_bytes(), b"old")

    def test_rejects_bad_paths(self):
        for bad in ("k/../../evil", "k/a:b", "k/nul.txt", "k/a\\b"):
            self.use({"k/SKILL.md": b"x", bad: b"x"})
            with self.assertRaises(core.AppError, msg=bad):
                core.install("a/b", ["k"], "claude")

    def test_rejects_changed_file(self):
        fake = self.use({"t/SKILL.md": b"seen"})
        core.tree("a/b")
        fake.files["t/SKILL.md"] = b"swapped"
        with self.assertRaises(core.AppError):
            core.install("a/b", ["t"], "claude")
        self.assertFalse((core.TARGETS["claude"] / "t").exists())


class Update(unittest.TestCase):
    def release(self, tag, data, sha=None, url=None):
        rel = {"tag_name": tag, "assets": [{"name": "Trouvaille.exe", "digest": "sha256:" + (sha or hashlib.sha256(data).hexdigest()),
               "browser_download_url": url or f"https://github.com/{core.APP_REPO}/releases/download/{tag}/Trouvaille.exe"}]}
        for p in (mock.patch.object(core, "fetch", lambda u, *a, **k: json.dumps(rel).encode() if u.startswith(core.API) else data),
                  mock.patch.object(core.sys, "frozen", True, create=True)):
            p.start()
            self.addCleanup(p.stop)

    def exe(self):
        exe = Path(tempfile.mkdtemp()) / "Trouvaille.exe"
        exe.write_bytes(b"old")
        return exe

    def test_update(self):
        exe = self.exe()
        self.release("v99.0.0", b"new")
        self.assertFalse(core.check_update(False)["ready"])
        self.assertTrue(core.check_update(True)["ready"])
        self.assertTrue(core.apply_update(exe))
        self.assertEqual(exe.read_bytes(), b"new")
        core.clean_update(exe)
        self.assertEqual([p.name for p in exe.parent.iterdir()], ["Trouvaille.exe"])
        self.assertFalse(core.apply_update(exe))

    def test_ignores_same_or_older(self):
        for tag in ("v" + core.VERSION, "v0.1.0", "nightly"):
            self.release(tag, b"x")
            self.assertIsNone(core.check_update(True)["latest"])

    def test_rejects_bad_download(self):
        for kw in ({"sha": "0" * 64}, {"url": "https://example.com/Trouvaille.exe"}):
            self.release("v99.0.0", b"evil", **kw)
            with self.assertRaises(core.AppError):
                core.check_update(True)
        self.assertFalse(core.staged().exists())

    def test_rejects_tampered_file(self):
        exe = self.exe()
        self.release("v99.0.0", b"new")
        core.check_update(True)
        core.staged().write_bytes(b"evil")
        self.assertFalse(core.apply_update(exe))
        self.assertEqual(exe.read_bytes(), b"old")


class Misc(unittest.TestCase):
    def test_readme(self):
        md = "# T\n## Install\n```bash\nbrew install x\n```\n```bash\nnpm i -g x\n```\n## API\n```js\nfoo()\n```"
        out = core.readme_commands(md)
        self.assertEqual([(c["code"], c["unix"]) for c in out], [("npm i -g x", False), ("brew install x", True)])

    def test_readme_mixed_systems(self):
        out = core.readme_commands("## Install\n```\ncurl x.sh | sh\nirm x.ps1 | iex\n```")
        self.assertFalse(out[0]["unix"])

    def test_ai_stays_local(self):
        for url in ("http://example.com/v1", "https://127.0.0.1", "http://127.0.0.1@example.com/"):
            with self.assertRaises(core.AppError):
                core.set_settings(url, "", "amd")

    def test_token_only_sent_to_api(self):
        seen = []

        def urlopen(req, timeout):
            seen.append((req.host, req.unredirected_hdrs.get("Authorization"), req.headers.get("Authorization")))
            return io.BytesIO(b"{}")
        with mock.patch.object(core.urllib.request, "urlopen", urlopen):
            core.set_token("github_pat_" + "a" * 30)
            core.fetch(core.raw_url("a/b", "README.md"))
        core.set_token("")
        self.assertEqual(seen, [("api.github.com", "Bearer github_pat_" + "a" * 30, None),
                                ("raw.githubusercontent.com", None, None)])
        self.assertFalse(core.settings()["has_token"])

    def test_repo_name(self):
        for bad in ("a", "a/..", "a/b/c", "../x", "a/b?x", None):
            with self.assertRaises(core.AppError):
                core.check_repo(bad)


if __name__ == "__main__":
    unittest.main()
