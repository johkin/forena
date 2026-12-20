"""Select affected checks for pull requests, main pushes and manual verification."""
import os
import re
import subprocess
import sys

COMPONENTS = ('application', 'database')


def select_scope(event, paths):
    if event not in {'pull_request', 'push'} or paths is None:
        return dict.fromkeys(COMPONENTS, True)
    scope = dict.fromkeys(COMPONENTS, False)
    for path in paths:
        if not path or path.startswith('docs/') or path in {'README.md', 'AGENTS.md', 'DESIGN.md', 'LICENSE'}:
            continue
        if path.startswith('.agents/') and (path.endswith('.md') or
                path == '.agents/skills/SUPABASE-LICENSE'):
            continue
        if path.startswith(('src/', 'public/', 'scripts/', 'supabase/functions/', 'vitest.config.')) or path in {
                '.github/workflows/ci.yml', 'package.json', 'package-lock.json', 'tsconfig.json', '.npmrc',
                'next.config.ts', 'next-env.d.ts', 'eslint.config.mjs', 'vercel.json'}:
            scope['application'] = True
        else:
            # Schema, shared and unknown inputs always require both checks.
            return dict.fromkeys(COMPONENTS, True)
    return scope


def changed_paths(base, root=None):
    """An unknown baseline cannot establish that any component is unchanged."""
    if not re.fullmatch(r'[0-9a-f]{40}', base or ''):
        return None
    ancestor = subprocess.run(['git', 'merge-base', '--is-ancestor', base, 'HEAD'],
                              cwd=root, stderr=subprocess.DEVNULL)
    if ancestor.returncode != 0:
        return None
    return subprocess.check_output([
        'git', 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD'
    ], cwd=root).decode().split('\0')


def verify_results(required, scope_result, results):
    if scope_result != 'success' or set(required) != set(COMPONENTS):
        raise ValueError('CI scope did not finish successfully')
    for component, value in required.items():
        if value not in {'true', 'false'}:
            raise ValueError('Missing or invalid CI scope')
        expected = 'success' if value == 'true' else 'skipped'
        if results.get(component) != expected:
            raise ValueError('Required CI jobs did not finish successfully')


if __name__ == '__main__':
    if sys.argv[1:] == ['verify']:
        verify_results(
            {name: os.environ.get(name.upper() + '_REQUIRED', '') for name in COMPONENTS},
            os.environ.get('SCOPE_RESULT', ''),
            {name: os.environ.get(name.upper() + '_RESULT', '') for name in COMPONENTS})
    elif sys.argv[1:] == ['select']:
        event = os.environ['GITHUB_EVENT_NAME']
        paths = changed_paths(os.environ.get('BASE_SHA'))
        for name, required in select_scope(event, paths).items():
            print(name + '=' + str(required).lower())
    else:
        raise SystemExit('Usage: ci_scope.py select|verify')
