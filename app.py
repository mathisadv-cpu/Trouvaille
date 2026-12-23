"""Trouvaille : fenêtre de l'application et petit serveur local qui la nourrit."""
import json
import os
import secrets
import subprocess
import sys
import threading
import traceback
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import core

WEB = Path(getattr(sys, "_MEIPASS", Path(__file__).parent)) / "web"
FILES = {"/": ("index.html", "text/html"), "/style.css": ("style.css", "text/css"),
         "/app.js": ("app.js", "text/javascript"), "/icon.svg": ("icon.svg", "image/svg+xml")}
TOKEN = secrets.token_urlsafe(24)
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
       "img-src 'self' https://avatars.githubusercontent.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


def open_link(url):
    if not url.startswith("https://github.com/"):
        raise core.AppError("Lien refusé.")
    webbrowser.open(url)
    return {}


window = None
restart = False


def restart_app():
    global restart
    if window:
        restart = True
        threading.Timer(0.3, window.destroy).start()
    return {}


ROUTES = {
    "catalogue": lambda b: core.catalogue(),
    "refresh": lambda b: core.refresh(b.get("part", "main")),
    "search": lambda b: core.search_web(b["text"]),
    "details": lambda b: core.details(b["repo"]),
    "install": lambda b: core.install(b["repo"], b["names"], b["target"]),
    "installed": lambda b: core.installed(),
    "uninstall": lambda b: core.uninstall(b["name"], b["target"]),
    "explain": lambda b: core.explain(b["repo"]),
    "settings": lambda b: core.settings(),
    "set_settings": lambda b: core.set_settings(b["ai_url"], b["ai_key"], b["gpu"]),
    "set_token": lambda b: core.set_token(b["token"]),
    "set_auto_update": lambda b: core.set_auto_update(b["on"]),
    "update": lambda b: core.check_update(b["download"]),
    "restart": lambda b: restart_app(),
    "open": lambda b: open_link(b["url"]),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body, mime="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.local() or path not in FILES:
            return self.reply(404, b"{}")
        name, mime = FILES[path]
        self.reply(200, (WEB / name).read_bytes(), mime)

    def do_POST(self):
        # Le jeton empêche un site web ouvert ailleurs de piloter l'application.
        if not self.local() or not secrets.compare_digest(self.headers.get("X-Token", ""), TOKEN):
            return self.reply(403, b"{}")
        route = ROUTES.get(self.path.removeprefix("/api/"))
        if not route:
            return self.reply(404, b"{}")
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            code, out = 200, route(body)
        except core.AppError as e:
            code, out = 400, {"error": str(e)}
        except Exception:
            traceback.print_exc()
            code, out = 500, {"error": "Erreur inattendue dans l'application."}
        self.reply(code, json.dumps(out, ensure_ascii=False).encode())


def main():
    global window
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    url = f"http://127.0.0.1:{server.server_port}/#{TOKEN}"
    if "--serveur" in sys.argv:  # développement : sans fenêtre
        print(url, flush=True)
        return server.serve_forever()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    import webview
    frozen = getattr(sys, "frozen", False)
    if frozen:
        core.clean_update(sys.executable)
    window = webview.create_window("Trouvaille", url, width=1320, height=860, min_size=(760, 560), background_color="#0d1117")
    webview.start()
    # Fenêtre fermée : plus rien n'est lu dans l'exe, on peut le remplacer.
    if frozen:
        core.apply_update(sys.executable)
        if restart:
            subprocess.Popen([sys.executable], env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"})


if __name__ == "__main__":
    main()
