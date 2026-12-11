import sqlite3
import unittest
from smtp_sender import SendUnavailable, approved_smtp, compose, send_once


def message(text="Odpověď"):
    return compose(from_address="diary@qa.invalid", to_address="client@qa.invalid",
                   subject="TEST odpověď", text=text, message_id="<reply@qa.invalid>",
                   parent_id="<incoming@qa.invalid>")


class SendTests(unittest.TestCase):
    def test_exact_reply_id_and_duplicate_guard(self):
        calls = []
        m = message()
        with sqlite3.connect(":memory:") as db:
            self.assertEqual(send_once(db, "operation-123456", m, lambda *x: calls.append(x)), "accepted")
            self.assertEqual(send_once(db, "operation-123456", m, lambda *x: calls.append(x)), "accepted")
            with self.assertRaisesRegex(ValueError, "operation_conflict"):
                send_once(db, "operation-123456", message("Jiný text"), lambda *x: calls.append(x))
        self.assertEqual(len(calls), 1)
        self.assertIn(b"In-Reply-To: <incoming@qa.invalid>", calls[0][2])

    def test_inconclusive_results_never_resend(self):
        def timeout(*_args):
            raise TimeoutError()
        m = message()
        with sqlite3.connect(":memory:") as db:
            self.assertEqual(send_once(db, "operation-123456", m, timeout), "uncertain")
            self.assertEqual(send_once(db, "operation-123456", m, lambda *_: self.fail("repeat")), "uncertain")

    def test_desktop_smtp_refused_without_network(self):
        with self.assertRaisesRegex(SendUnavailable, "application_relay_required"):
            approved_smtp(host="smtp.cesky-hosting.cz.", port=465, username="qa", password="qa",
                          sender="diary@qa.invalid", mode="tls")


if __name__ == "__main__":
    unittest.main()
