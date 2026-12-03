"""Run Proforma Desk on the local loopback interface."""
from email import policy
from email.parser import BytesParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from zipfile import BadZipFile

from openpyxl.utils.exceptions import InvalidFileException
from pymupdf import FileDataError

from purchase_order import fill_template, inspect_order


PORT = 8765
MAX_UPLOAD = 24 * 1024 * 1024
ROOT = Path(__file__).resolve().parent
STATIC = {
    "/": ("index.html", "text/html"),
    "/app.js": ("app.js", "text/javascript"),
    "/purchase-order": ("purchase-order.html", "text/html"),
    "/purchase-order.html": ("purchase-order.html", "text/html"),
    "/browser-engine.mjs": ("browser-engine.mjs", "text/javascript"),
    "/document-tools.mjs": ("document-tools.mjs", "text/javascript"),
    "/bulk-engine.mjs": ("bulk-engine.mjs", "text/javascript"),
    "/bulk.html": ("bulk.html", "text/html"),
    "/bulk.js": ("bulk.js", "text/javascript"),
    "/import.css": ("import.css", "text/css"),
    "/Proforma-Bulk-Import-Template.xlsx": (
        "Proforma-Bulk-Import-Template.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ),
    "/purchase-order.js": ("purchase-order.js", "text/javascript"),
}


class Handler(BaseHTTPRequestHandler):
    def send_content(self, status, type_, data, filename=None):
        self.send_response(status)
        self.send_header("Content-Type", type_)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(data)

    def local_request(self):
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        if host not in (f"127.0.0.1:{PORT}", f"localhost:{PORT}") or (
            origin and origin != f"http://{host}"
        ):
            self.send_error(403)
            return False
        return True

    def do_GET(self):
        if not self.local_request():
            return
        if self.path not in STATIC:
            self.send_error(404)
            return
        filename, type_ = STATIC[self.path]
        self.send_content(200, type_, (ROOT / filename).read_bytes())

    def do_POST(self):
        if not self.local_request():
            return
        if self.path not in ("/review", "/generate", "/draft"):
            self.send_error(404)
            return
        try:
            files, values = self.read_form()
            order = inspect_order(files["order"], files["catalog"], files.get("summary"))
            if self.path != "/review":
                draft = self.path == "/draft"
                result = fill_template(files["template"], order, values, draft=draft)
                filename = "proforma-draft.pdf" if draft else "proforma-invoice.pdf"
                self.send_content(200, "application/pdf", result, filename)
            else:
                self.send_content(200, "application/json", json.dumps(order).encode())
        except KeyError:
            self.send_problem("Select the purchase order, price catalog, and template.")
        except (BadZipFile, FileDataError, InvalidFileException):
            self.send_problem("Check that the selected PDFs and Excel workbooks are readable.")
        except ValueError as error:
            self.send_problem(str(error))

    def read_form(self):
        content_type = self.headers.get("Content-Type", "")
        size = int(self.headers.get("Content-Length", 0))
        if not 0 < size <= MAX_UPLOAD or not content_type.startswith("multipart/form-data;"):
            raise ValueError("Upload the required files. The combined limit is 24 MB.")
        message = BytesParser(policy=policy.default).parsebytes(
            f"Content-Type: {content_type}\r\n\r\n".encode() + self.rfile.read(size)
        )
        files, values = {}, {}
        for part in message.iter_parts():
            key = part.get_param("name", header="content-disposition")
            data = part.get_payload(decode=True)
            if part.get_filename() and data:
                files[key] = data
            elif part.get_filename() is None:
                values[key] = data.decode("utf-8").strip()
        return files, values

    def send_problem(self, message):
        self.send_content(400, "application/json", json.dumps({"error": message}).encode())


if __name__ == "__main__":
    print(f"Proforma Desk is running at http://127.0.0.1:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
