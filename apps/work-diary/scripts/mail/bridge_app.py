"""Private WSGI connector. Expose behind HTTPS only; never run public plaintext."""
import hmac
import imaplib
import json
import os
import ssl
import sqlite3
import re
from imap_reader import MAILBOX, MailError, read_page
from smtp_sender import SendUnavailable, approved_smtp, compose, send_once


def response(start, status, value):
    body = json.dumps(value, ensure_ascii=False).encode("utf-8")
    start(status, [("Content-Type", "application/json"), ("Cache-Control", "no-store"),
                   ("Content-Length", str(len(body)))])
    return [body]


def application(environ, start_response):
    path = environ.get("PATH_INFO")
    if path not in ("/v1/sync", "/v1/pilot-reply") or environ.get("REQUEST_METHOD") != "POST":
        return response(start_response, "404 Not Found", {"error": "not_found"})
    token = os.environ.get("PD_MAIL_BRIDGE_TOKEN", "")
    auth = environ.get("HTTP_AUTHORIZATION", "")
    if len(token) < 32 or not hmac.compare_digest(auth.encode(), ("Bearer " + token).encode()):
        return response(start_response, "404 Not Found", {"error": "not_found"})
    try:
        n = int(environ.get("CONTENT_LENGTH", "0"))
        if not 0 < n <= (12000 if path == "/v1/pilot-reply" else 2048):
            raise MailError("invalid_payload")
        body = json.loads(environ["wsgi.input"].read(n))
        user = os.environ.get("PD_MAIL_IMAP_USER")
        if path == "/v1/pilot-reply":
            return response(start_response, "200 OK", pilot_reply(body, user))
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
    except (OSError, imaplib.IMAP4.error, ValueError, UnicodeError, LookupError, TypeError, sqlite3.Error, SendUnavailable):
        return response(start_response, "502 Bad Gateway", {"error": "imap_read_failed"})


def pilot_reply(body, user):
    target = os.environ.get("PD_MAIL_PILOT_TEST_TO")
    if (os.environ.get("PD_MAIL_PILOT_SEND") != "1" or not user or not target or target.lower() == user.lower() or
            set(body) != {"operation", "mailbox", "recipient", "parentId", "subject", "text", "at"} or
            body["mailbox"] != user or body["recipient"] != target or
            type(body["at"]) is not int or not 1 <= body["at"] <= 4_102_444_800_000 or
            type(body["operation"]) is not str or not re.fullmatch(r"[a-zA-Z0-9_-]{16,100}", body["operation"]) or
            type(body["subject"]) is not str or type(body["text"]) is not str or len(body["text"]) > 4000):
        raise MailError("pilot_send_not_permitted")
    state_path = os.environ.get("PD_MAIL_PILOT_STATE_PATH")
    host, imap_password = os.getenv("PD_MAIL_IMAP_HOST"), os.getenv("PD_MAIL_IMAP_PASSWORD")
    folder = os.getenv("PD_MAIL_SENT_FOLDER", "")
    if not state_path or not os.path.isabs(state_path) or not host or not imap_password or not MAILBOX.fullmatch(folder):
        raise MailError("pilot_send_configuration_required")
    smtp = approved_smtp(host=os.getenv("PD_MAIL_APP_SMTP_HOST"), port=int(os.getenv("PD_MAIL_APP_SMTP_PORT", "0")),
                         username=os.getenv("PD_MAIL_APP_SMTP_USER"), password=os.getenv("PD_MAIL_APP_SMTP_PASSWORD"),
                         sender=user, mode=os.getenv("PD_MAIL_APP_SMTP_MODE"))
    message_id = "<pd-pilot-" + body["operation"] + "@" + user.split("@", 1)[1] + ">"
    message = compose(from_address=user, to_address=target, subject=body["subject"], text=body["text"],
                      message_id=message_id, parent_id=body["parentId"], timestamp=body["at"] / 1000)
    # Verify Sent before consuming any send operation. Resuming an already
    # accepted operation may attempt archive only, never SMTP again.
    with imaplib.IMAP4_SSL(host, 993, ssl_context=ssl.create_default_context(), timeout=12) as client:
        client.login(user, imap_password)
        if client.select(f'"{folder}"', readonly=True)[0] != "OK":
            raise MailError("sent_unavailable")
        with sqlite3.connect(state_path) as db:
            result, fresh = send_once(db, body["operation"], message, smtp, result_detail=True)
        if result != "accepted":
            return {"state": "uncertain"}
        try:
            status, matches = client.uid("SEARCH", None, "HEADER", "Message-ID", message_id)
            if status != "OK":
                return {"state": "archive_pending"}
            if not matches[0].strip():
                if not fresh or client.append(f'"{folder}"', None, None, message.as_bytes())[0] != "OK":
                    return {"state": "archive_pending"}
        except (OSError, imaplib.IMAP4.error):
            return {"state": "archive_pending"}
        return {"state": "accepted"}
