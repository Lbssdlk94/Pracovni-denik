"""Read-only, bounded IMAPS adapter. Run on a trusted host, not in the browser."""
import argparse
import hashlib
import imaplib
import json
import os
import re
import ssl
import sys
from email import policy
from email.parser import BytesParser
from email.utils import parsedate_to_datetime

MAX_MESSAGE_BYTES = 8 * 1024 * 1024
MAX_BATCH_BYTES = 16 * 1024 * 1024
MAX_MESSAGES = 20
ID = re.compile(r"<[^\s<>@]+@[^\s<>@]+>")
MAILBOX = re.compile(r"^[A-Za-z0-9._/ -]{1,120}$")


class MailError(Exception):
    """Fixed diagnostic codes only; do not include credentials or messages."""


def parse_message(raw, folder, direction, validity, uid):
    message = BytesParser(policy=policy.default).parsebytes(raw)
    sender = list(getattr(message["From"], "addresses", ()))
    if len(sender) != 1:
        raise MailError("unsupported_sender")

    def header_addresses(key):
        return list(dict.fromkeys(address.addr_spec.lower() for address in
                                  getattr(message[key], "addresses", ()) if address.domain))

    def message_ids(key):
        return [s for s in ID.findall(str(message.get(key, ""))) if len(s) <= 300]

    references = message_ids("In-Reply-To") + message_ids("References")
    attachment_list = []
    for part in message.walk():
        if part.is_multipart() or not (part.is_attachment() or part.get_filename()):
            continue
        data = part.get_payload(decode=True) or b""
        attachment_list.append(dict(name=(part.get_filename() or "Příloha").replace("\x00", "")[:200],
                                    mime=part.get_content_type(), size=len(data),
                                    sha256=hashlib.sha256(data).hexdigest()))
        if len(attachment_list) > 20:
            raise MailError("too_many_attachments")
    text_part = message.get_body(preferencelist=("plain",))
    text = text_part.get_content(errors="replace") if text_part else ""
    occurred_at = parsedate_to_datetime(str(message["Date"]))
    if occurred_at.tzinfo is None:
        raise MailError("date_without_timezone")
    keys = message_ids("Message-ID")
    return dict(folder=folder, uidValidity=validity, uid=uid, direction=direction,
                messageId=keys[0] if len(keys) == 1 else None,
                references=list(dict.fromkeys(references))[:30],
                **{"from": sender[0].addr_spec.lower()},
                to=header_addresses("To"), cc=header_addresses("Cc"),
                subject=str(message.get("Subject", "")).replace("\x00", "")[:500],
                text=text.replace("\x00", "")[:250000],
                occurredAt=int(occurred_at.timestamp() * 1000), attachments=attachment_list)


def read_page(client, *, folder, direction, after, validity=None, baseline_only=False):
    if not MAILBOX.fullmatch(folder) or direction not in ("incoming", "outgoing"):
        raise MailError("invalid_configured_folder")
    if client.select(f'"{folder}"', readonly=True)[0] != "OK":
        raise MailError("folder_unavailable")
    current = int(client.response("UIDVALIDITY")[1][0])
    uidnext = int(client.response("UIDNEXT")[1][0])
    if not (0 < current < 2**32 and 0 < uidnext < 2**32):
        raise MailError("invalid_server_cursor")
    if validity is not None and current != validity:
        raise MailError("uidvalidity_changed_rebaseline_required")
    if baseline_only:
        return dict(folder=folder, uidValidity=current, lastUid=uidnext - 1, items=[])
    if not (0 <= after < 2**32 - 1) or validity is None or after >= uidnext:
        raise MailError("invalid_persisted_cursor")
    # Search a finite UID interval so a busy server cannot return an
    # unbounded result, even if the first page is empty after expunges.
    high = min(after + 500, uidnext - 1)
    if high <= after:
        return dict(folder=folder, uidValidity=current, lastUid=after, items=[])
    status, data = client.uid("SEARCH", None, "UID", f"{after + 1}:{high}")
    if status != "OK":
        raise MailError("search_failed")
    uids = sorted({int(x) for x in data[0].split() if after < int(x) <= high})
    items, used, cursor = [], 0, after
    for uid in uids[:MAX_MESSAGES]:
        status, size = client.uid("FETCH", str(uid), "(RFC822.SIZE)")
        counts = re.findall(rb"RFC822\.SIZE (\d+)", b" ".join(s for s in size if isinstance(s, bytes)))
        if status != "OK" or len(counts) != 1:
            raise MailError("size_missing")
        length = int(counts[0])
        if length > MAX_MESSAGE_BYTES:
            raise MailError("message_too_large_stop_before_checkpoint")
        if used + length > MAX_BATCH_BYTES:
            break
        status, blob = client.uid("FETCH", str(uid), "(BODY.PEEK[])")
        bodies = [entry[1] for entry in blob if isinstance(entry, tuple)]
        if status != "OK" or len(bodies) != 1 or len(bodies[0]) != length:
            raise MailError("body_fetch_failed")
        items.append(parse_message(bodies[0], folder, direction, current, uid))
        used, cursor = used + length, uid
    return dict(folder=folder, uidValidity=current, lastUid=high if len(items) == len(uids) else cursor, items=items)


def main():
    parser = argparse.ArgumentParser(description="Authorized IMAPS mailbox scan; no writes to the mailbox.")
    parser.add_argument("--direction", required=True, choices=["incoming", "outgoing"])
    parser.add_argument("--after", type=int, default=0)
    parser.add_argument("--uid-validity", type=int)
    parser.add_argument("--baseline-only", action="store_true")
    args = parser.parse_args()
    host = os.getenv("PD_MAIL_IMAP_HOST")
    user, secret = os.getenv("PD_MAIL_IMAP_USER"), os.getenv("PD_MAIL_IMAP_PASSWORD")
    if not host or not user or not secret:
        raise MailError("imap_configuration_required")
    folder = "INBOX" if args.direction == "incoming" else os.getenv("PD_MAIL_SENT_FOLDER", "")
    with imaplib.IMAP4_SSL(host, 993, ssl_context=ssl.create_default_context(), timeout=12) as client:
        client.login(user, secret)
        page = read_page(client, folder=folder, direction=args.direction, after=args.after,
                         validity=args.uid_validity, baseline_only=args.baseline_only)
    json.dump(page, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    try:
        main()
    except MailError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except (OSError, imaplib.IMAP4.error, ValueError, UnicodeError, LookupError, TypeError):
        print("imap_read_failed", file=sys.stderr)
        sys.exit(1)
