"""Skip only unaffected checks, keeping complete current-release verification."""
import itertools
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest
from ci_scope import COMPONENTS, changed_paths, select_scope, verify_results


class CiScope(unittest.TestCase):
    def test_application_changes_select_only_application(self):
        for event in ('pull_request', 'push'):
            for path in ('src/components/header.tsx', 'src/app/page.tsx', 'package-lock.json',
                         'supabase/functions/worker/index.ts', '.github/workflows/ci.yml',
                         'scripts/deploy/ci_scope.py', 'scripts/deploy/test_ci_scope.py',
                         'scripts/browser/attendance-browser.mjs'):
                with self.subTest(event=event, path=path):
                    self.assertEqual(select_scope(event, [path]),
                                     dict(application=True, database=False))

    def test_schema_shared_and_unknown_inputs_require_both_checks(self):
        for event in ('pull_request', 'push'):
            for path in ('proxy.ts', 'tests/run-activity-timing.mjs', 'supabase/migrations/010.sql',
                         '.github/workflows/deploy-production.yml', '.github/workflows/deploy-notification-worker.yml',
                         '.agents/unknown-tool', 'new-toolchain.conf'):
                with self.subTest(event=event, path=path):
                    self.assertEqual(select_scope(event, [path]),
                                     dict(application=True, database=True))

    def test_mixed_changes_combine_checks_independent_of_order(self):
        paths = ['docs/design-spec.md', 'src/components/header.tsx', 'supabase/migrations/010.sql']
        for order in itertools.permutations(paths):
            self.assertEqual(select_scope('pull_request', order),
                             dict(application=True, database=True))

    def test_documentation_does_not_require_builds(self):
        for event in ('pull_request', 'push'):
            paths = ['README.md', 'docs/design-spec.md', '.agents/skills/foo/SKILL.md',
                     '.agents/skills/SUPABASE-LICENSE']
            self.assertEqual(select_scope(event, paths), dict(application=False, database=False))

    def test_unknown_baseline_manual_and_unknown_events_require_every_check(self):
        for event, paths in [('push', None), ('pull_request', None),
                             ('workflow_dispatch', []), ('unknown', [])]:
            self.assertEqual(select_scope(event, paths),
                             dict(application=True, database=True))

    def test_workflow_baseline_lookup_handles_api_failure_under_strict_bash(self):
        root = Path(__file__).resolve().parents[2]
        workflow = (root / '.github/workflows/ci.yml').read_text()
        step = workflow.split('      - name: Compare main with its last successful verification\n', 1)[1]
        step = step.split('\n      - name:', 1)[0]
        script = textwrap.dedent(step.split('        run: |\n', 1)[1])
        commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
        with tempfile.TemporaryDirectory() as directory:
            temporary = Path(directory)
            gh = temporary / 'gh'
            gh.write_text('#!/bin/sh\nprintf "%s\\n" "$LOOKUP_OUTPUT"\nexit "$LOOKUP_STATUS"\n')
            gh.chmod(0o755)
            github_env = temporary / 'github-env'
            for status, output, expected in [(0, commit, commit), (0, '', ''),
                                             (1, '', ''), (1, commit, '')]:
                with self.subTest(status=status, output=output):
                    github_env.write_text('')
                    result = subprocess.run(['bash', '-euo', 'pipefail', '-c', script],
                        env={**os.environ, 'PATH': directory + os.pathsep + os.environ['PATH'],
                             'GITHUB_REPOSITORY': 'example/repository', 'GITHUB_ENV': str(github_env),
                             'LOOKUP_OUTPUT': output, 'LOOKUP_STATUS': str(status)},
                        capture_output=True, text=True)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertEqual(github_env.read_text(), f'MAIN_BASE_SHA={expected}\n')
                    if not expected:
                        self.assertEqual(select_scope('push', changed_paths(expected, root)),
                             dict(application=True, database=True))

    def test_changes_since_successful_baseline_include_intermediate_failed_commits(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            subprocess.run(['git', 'init', '--quiet'], cwd=root, check=True)
            def commit(name):
                (root / name).parent.mkdir(parents=True, exist_ok=True)
                (root / name).write_text(name)
                subprocess.run(['git', 'add', '.'], cwd=root, check=True)
                subprocess.run(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
                                'commit', '--quiet', '-m', name], cwd=root, check=True)
                return subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
            baseline = commit('README.md')
            intermediate = commit('supabase/migrations/change.sql')  # An intervening unsuccessful build.
            commit('src/app/page.tsx')
            paths = changed_paths(baseline, root)
            scope = select_scope('push', paths)
            self.assertTrue(scope['database'])
            self.assertTrue(scope['application'])
            self.assertIsNone(changed_paths('', root))
            self.assertIsNone(changed_paths('0' * 40, root))
            subprocess.run(['git', 'checkout', '--quiet', baseline], cwd=root, check=True)
            self.assertIsNone(changed_paths(intermediate, root))

    def test_valid_combinations_and_all_unexpected_results(self):
        for flags in itertools.product(['true', 'false'], repeat=len(COMPONENTS)):
            required = dict(zip(COMPONENTS, flags))
            valid = {name: 'success' if required[name] == 'true' else 'skipped' for name in COMPONENTS}
            verify_results(required, 'success', valid)
            for job in valid:
                for state in ['', 'failure', 'cancelled', 'skipped', 'success']:
                    if state != valid[job]:
                        with self.subTest(flags=flags, job=job, state=state):
                            with self.assertRaises(ValueError):
                                verify_results(required, 'success', {**valid, job: state})
            for state in ['', 'failure', 'cancelled', 'skipped']:
                with self.assertRaises(ValueError):
                    verify_results(required, state, valid)
        for required in [{}, dict.fromkeys(COMPONENTS, ''), dict.fromkeys(COMPONENTS, 'unknown')]:
            with self.assertRaises(ValueError):
                verify_results(required, 'success', valid)
