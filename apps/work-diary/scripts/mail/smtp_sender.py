"""Private SMTP adapter for a provider-approved application relay only.

Do not expose as a public endpoint. The caller must enforce mailbox/send grants,
attach audited customer context, and show the final recipient before calling.
"""
import hashlib
import re
import smtplib
import sqlite3
import ssl
from email import policy
from email.message import EmailMessage
from email.utils import formatdate

OP = re.compile(r"[A-Za-z0-9_-]{16,100}")
ADDRESS = re.compile(r"[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+")


class SendUnavailable(Exception):
    pass


def compose(*, from_address, to_address, subject, text, message_id, parent_id=None, timestamp=None):
    if any(not isinstance(a, str) or len(a) > 254 or not ADDRESS.fullmatch(a)
           for a in (from_address, to_address)):
        raise ValueError("invalid_address")
    if len(subject) > 500 or len(text) > 250000 or not text.strip():
        raise ValueError("invalid_content")
    if not re.fullmatch(r"<[^\s<>@]+@[^\s<>@]+>", message_id):
        raise ValueError("invalid_message_id")
    message = EmailMessage(policy=policy.SMTP)
    message["From"], message["To"] = from_address, to_address
    message["Subject"], message["Message-ID"] = subject, message_id
    message["Date"] = formatdate(timestamp, usegmt=True)
    if parent_id:
        if not re.fullmatch(r"<[^\s<>@]+@[^\s<>@]+>", parent_id):
            raise ValueError("invalid_reference")
        message["In-Reply-To"] = message["References"] = parent_id
    message.set_content(text)
    return message


def send_once(db, operation, msg, transport, *, result_detail=False):
    """Transport returns only after SMTP accepts DATA; unknown is never retried."""
    def outcome(state, fresh):
        return (state, fresh) if result_detail else state

    if not OP.fullmatch(operation):
        raise ValueError("invalid_operation")
    raw = msg.as_bytes()
    fingerprint = hashlib.sha256(raw).hexdigest()
    db.execute("""CREATE TABLE IF NOT EXISTS send_operations
        (id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL)""")
    cursor = db.execute("INSERT OR IGNORE INTO send_operations VALUES (?,?,?)",
                        (operation, fingerprint, "uncertain"))
    db.commit()  # A crash after SMTP accepts can never requeue this operation.
    if not cursor.rowcount:
        prior = db.execute("SELECT digest,state FROM send_operations WHERE id=?", (operation,)).fetchone()
        if prior[0] != fingerprint:
            raise ValueError("operation_conflict")
        return outcome(prior[1], False)
    try:
        transport(str(msg["From"]), str(msg["To"]), raw)
    except (OSError, smtplib.SMTPException, SendUnavailable):
        return outcome("uncertain", True)
    db.execute("UPDATE send_operations SET state='accepted' WHERE id=?", (operation,))
    db.commit()
    return outcome("accepted", True)


def approved_smtp(*, host, port, username, password, sender, mode):
    """Validate TLS and prevent use of Český hosting's desktop-client SMTP."""
    if (not host or host.lower().strip().rstrip(".") == "smtp.cesky-hosting.cz"
            or not 1 <= port <= 65535 or port == 25 or mode not in ("tls", "starttls") or not username or not password):
        raise SendUnavailable("application_relay_required")
    secure = ssl.create_default_context()

    def send(from_address, to_address, raw):
        if from_address.lower() != sender.lower():
            raise SendUnavailable("sender_mismatch")
        conn = (smtplib.SMTP_SSL(host, port, timeout=12, context=secure) if mode == "tls"
                else smtplib.SMTP(host, port, timeout=12))
        try:
            if mode == "starttls":
                conn.ehlo()
                conn.starttls(context=secure)
                conn.ehlo()
            conn.login(username, password)
            if conn.sendmail(from_address, [to_address], raw):
                raise SendUnavailable("recipient_rejected")
        finally:
            # QUIT is not another evidence requirement after acknowledged DATA.
            conn.close()
    return send
