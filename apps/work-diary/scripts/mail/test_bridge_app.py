import io
import json
import os
import unittest
from unittest.mock import patch
from bridge_app import application

TOKEN = "x" * 40


def request(path, data, token=TOKEN):
    body = json.dumps(data).encode()
    env = {"PATH_INFO": path, "REQUEST_METHOD": "POST", "HTTP_AUTHORIZATION": "Bearer " + token,
           "CONTENT_LENGTH": str(len(body)), "wsgi.input": io.BytesIO(body)}
    status = []
    value = application(env, lambda s, _: status.append(s))
    return status[0], json.loads(b"".join(value))


class AuthTest(unittest.TestCase):
    @patch.dict(os.environ, {"PD_MAIL_BRIDGE_TOKEN": TOKEN, "PD_MAIL_IMAP_USER": "pilot@qa.invalid"})
    @patch("bridge_app.imaplib.IMAP4_SSL")
    def test_bad_token_and_wrong_mailbox_do_not_call_imap(self, imap):
        data = {"mailbox": "other@qa.invalid", "direction": "incoming", "baselineOnly": True,
                "after": 0, "uidValidity": None}
        self.assertTrue(request("/v1/sync", data, token="wrong")[0].startswith("404"))
        self.assertTrue(request("/v1/sync", data)[0].startswith("409"))
        imap.assert_not_called()

    @patch.dict(os.environ, {"PD_MAIL_BRIDGE_TOKEN": TOKEN, "PD_MAIL_IMAP_USER": "pilot@qa.invalid",
                             "PD_MAIL_PILOT_TEST_TO": "recipient@qa.invalid", "PD_MAIL_PILOT_SEND": "1"})
    @patch("bridge_app.approved_smtp")
    def test_unapproved_pilot_recipient_does_not_call_smtp(self, smtp):
        data = {"operation": "pilot-test-operation", "mailbox": "pilot@qa.invalid",
                "recipient": "wrong@qa.invalid", "parentId": "<parent@qa.invalid>", "subject": "Re: test",
                "text": "QA", "at": 1796983200000}
        self.assertTrue(request("/v1/pilot-reply", data)[0].startswith("409"))
        smtp.assert_not_called()


if __name__ == "__main__":
    unittest.main()
