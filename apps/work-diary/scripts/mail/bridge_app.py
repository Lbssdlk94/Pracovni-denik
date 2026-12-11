"""Private WSGI connector. Expose behind HTTPS only; never run public plaintext."""
import hmac
import imaplib
import json
import os
import ssl
from imap_reader import MailError, read_page


def response(start, status, value):
    body = json.dumps(value, ensure_ascii=False).encode("utf-8")
    start(status, [("Content-Type", "application/json"), ("Cache-Control", "no-store"),
                   ("Content-Length", str(len(body)))])
    return [body]


def application(environ, start_response):
    if environ.get("PATH_INFO") != "/v1/sync" or environ.get("REQUEST_METHOD") != "POST":
        return response(start_response, "404 Not Found", {"error": "not_found"})
    token = os.environ.get("PD_MAIL_BRIDGE_TOKEN", "")
    auth = environ.get("HTTP_AUTHORIZATION", "")
    if len(token) < 32 or not hmac.compare_digest(auth.encode(), ("Bearer " + token).encode()):
        return response(start_response, "404 Not Found", {"error": "not_found"})
    try:
        n = int(environ.get("CONTENT_LENGTH", "0"))
        if not 0 < n <= 2048:
            raise MailError("invalid_payload")
        body = json.loads(environ["wsgi.input"].read(n))
        user = os.environ.get("PD_MAIL_IMAP_USER")
        if (set(body) != {"mailbox", "direction", "baselineOnly", "after", "uidValidity"}
                or body["mailbox"] != user or body["direction"] not in ("incoming", "outgoing")
                or type(body["after"]) is not int or type(body["baselineOnly"]) is not bool
                or (body["uidValidity"] is not None and type(body["uidValidity"]) is not int)):
            raise MailError("invalid_payload")
        host, secret = os.environ.get("PD_MAIL_IMAP_HOST"), os.environ.get("PD_MAIL_IMAP_PASSWORD")
        if not host or not user or not secret:
            raise MailError("imap_configuration_required")
        folder = "INBOX" if body["direction"] == "incoming" else os.environ.get("PD_MAIL_SENT_FOLDER", "")
        with imaplib.IMAP4_SSL(host, 993, ssl_context=ssl.create_default_context(), timeout=12) as client:
            client.login(user, secret)
            page = read_page(client, folder=folder, direction=body["direction"], after=body["after"],
                             validity=body["uidValidity"], baseline_only=body["baselineOnly"])
        return response(start_response, "200 OK", page)
    except MailError as error:
        return response(start_response, "409 Conflict", {"error": str(error)})
    except (OSError, imaplib.IMAP4.error, ValueError, UnicodeError, LookupError, TypeError):
        return response(start_response, "502 Bad Gateway", {"error": "imap_read_failed"})
