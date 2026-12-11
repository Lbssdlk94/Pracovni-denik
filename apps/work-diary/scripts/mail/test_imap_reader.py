import unittest
from email.message import EmailMessage
from imap_reader import MailError, read_page, parse_message


def message():
    m = EmailMessage()
    m["From"], m["To"] = "qa@example.invalid", "diary@example.invalid"
    m["Subject"] = "Poptávka – závlaha"
    m["Date"] = "Fri, 11 Dec 2026 10:00:00 +0000"
    m["Message-ID"] = "<m@example.invalid>"
    m["References"] = "<old@example.invalid>"
    m["In-Reply-To"] = "<parent@example.invalid>"
    m.set_content("Česká zpráva")
    m.add_alternative("<script>alert('not returned')</script>", subtype="html")
    m.add_attachment(b"PDF example", maintype="application", subtype="pdf", filename="zkušební.pdf")
    return m.as_bytes()


class Inbox:
    def __init__(self):
        self.payload = message()
        self.commands = []

    def select(self, folder, readonly=False):
        if not readonly:
            raise AssertionError("Mailbox must be read only")
        return "OK", [b"2"]

    def response(self, state):
        return state, [b"55" if state == "UIDVALIDITY" else b"103"]

    def uid(self, command, *args):
        self.commands.append((command, args))
        if command == "SEARCH":
            return "OK", [b"100 101 102"]
        if args[1] == "(RFC822.SIZE)":
            return "OK", [f"1 (RFC822.SIZE {len(self.payload)})".encode()]
        assert args[1] == "(BODY.PEEK[])"
        return "OK", [(b"1 FETCH", self.payload)]


class ReaderTests(unittest.TestCase):
    def test_normalize_html_attachment_and_refs(self):
        item = parse_message(message(), "INBOX", "incoming", 55, 100)
        self.assertEqual(item["references"], ["<parent@example.invalid>", "<old@example.invalid>"])
        self.assertEqual(item["text"].strip(), "Česká zpráva")
        self.assertEqual(item["attachments"][0]["name"], "zkušební.pdf")
        self.assertNotIn("filename", item)

    def test_baseline_changes_nothing(self):
        c = Inbox()
        page = read_page(c, folder="INBOX", direction="incoming", after=0, baseline_only=True)
        self.assertEqual(page["lastUid"], 102)
        self.assertEqual(c.commands, [])

    def test_page_excludes_already_seen_uid_and_uses_peek(self):
        c = Inbox()
        page = read_page(c, folder="Sent", direction="outgoing", after=100, validity=55)
        self.assertEqual([x["uid"] for x in page["items"]], [101, 102])
        self.assertEqual(page["lastUid"], 102)

    def test_uidvalidity_change_fails_before_pull(self):
        c = Inbox()
        with self.assertRaisesRegex(MailError, "uidvalidity_changed"):
            read_page(c, folder="INBOX", direction="incoming", after=1, validity=99)
        self.assertEqual(c.commands, [])


if __name__ == "__main__":
    unittest.main()
