"""Check the CLI argument boundary in the staged Next smoke probe."""
from pathlib import Path
import shlex
import unittest


class NextSmoke(unittest.TestCase):
    def test_probe_uses_environment_auth_and_forwards_curl_options(self):
        root = Path(__file__).resolve().parents[2]
        workflow = (root / ".github/workflows/deploy-production.yml").read_text()
        stage = workflow.split("- name: Stage, smoke-test and promote current main")[1]
        step = stage.split("- name:", 1)[0]
        env, script = step.split("run: |", 1)
        self.assertIn("VERCEL_TOKEN: ${{ secrets.VERCEL_TOKEN }}", env)
        probe, = (line for line in script.splitlines() if line.strip().startswith("vercel curl "))
        args = shlex.split(probe)
        boundary = args.index("--")
        self.assertEqual(args[:boundary], ["vercel", "curl", "$url/login", "--scope", "$VERCEL_ORG_ID"])
        self.assertEqual(args[boundary + 1:], [
            "--fail", "--silent", "--show-error", "--max-time", "60", "--output", "/dev/null",
        ])
