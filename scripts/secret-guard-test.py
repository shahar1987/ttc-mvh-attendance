import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location("guard", pathlib.Path(__file__).with_name("secret-guard.py"))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

class GuardTests(unittest.TestCase):
    def test_credentials_and_dump(self):
        self.assertTrue(guard.scan(".env.local", b""))
        self.assertTrue(guard.scan("exports/players.json", b"{}"))
        self.assertTrue(guard.scan("src.js", ("gh" + "p_" + "A" * 36).encode()))
        self.assertTrue(guard.scan("src.js", ("-----BEGIN " + "PRIVATE KEY-----").encode()))
        self.assertFalse(guard.scan(".env.example", b"API_KEY=replace-me"))
    def test_public_firebase_key_not_treated_as_secret(self):
        self.assertFalse(guard.scan("src.js", ("AI" + "za" + "A" * 35).encode()))
    def test_credential_json(self):
        self.assertTrue(guard.scan("file.json", ('"private_'+'key": "' + 'a'*25 + '"').encode()))
        self.assertFalse(guard.scan("file.json", b'{"client_secret":"placeholder"}'))

if __name__ == "__main__":
    unittest.main()
