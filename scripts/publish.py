"""Publish a clean release from the source archive using a signed-in GitHub CLI."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

REPOSITORY = 'meituan-spending-curve-2026'
ROOT = Path(__file__).resolve().parents[1]
FILES = [
    'README.md', 'LICENSE', '.gitignore', 'requirements.txt', 'data/README.md',
    'data/samples.csv', 'docs/index.html', 'docs/.nojekyll', 'scripts/build.py',
    'scripts/publish.py', 'src/app.js', 'src/model.js', 'src/page.html',
    'src/style.css', 'tests/model.test.cjs'
]


def command(*args, cwd=ROOT, body=None):
    result = subprocess.run(args, cwd=cwd, input=body, capture_output=True, text=True,
                            encoding='utf-8', errors='replace')
    if result.returncode:
        raise SystemExit(result.stderr.strip() or 'Failed: ' + args[0])
    return result.stdout.strip()


def prepare(dest, login):
    for name in FILES:
        path = ROOT / name
        if name == 'docs/.nojekyll' and not path.exists():
            (dest / name).touch()
            continue
        if not path.is_file() or path.is_symlink():
            raise SystemExit('Missing or unexpected file: ' + name)
        (dest / name).parent.mkdir(exist_ok=True, parents=True)
        shutil.copyfile(path, dest / name)
    git = lambda *args: command('git', *args, cwd=dest)
    git('init', '-b', 'main')
    git('add', '--', *FILES)
    git('-c', 'user.name=' + login, '-c', f'user.email={login}@users.noreply.github.com',
        'commit', '-m', 'Publish 2026 Meituan spending curves and anonymized observations')


def main():
    if not shutil.which('gh') or not shutil.which('git'):
        raise SystemExit('Install Git and GitHub CLI, then run gh auth login.')
    login = command('gh', 'api', '--hostname', 'github.com', 'user', '--jq', '.login')
    target = login + '/' + REPOSITORY
    print('This will create a NEW PUBLIC GitHub repository and enable Pages:', target)
    if input('Type the repository name to publish: ').strip() != REPOSITORY:
        raise SystemExit('Cancelled.')
    with tempfile.TemporaryDirectory() as folder:
        temp = Path(folder)
        prepare(temp, login)
        command('gh', 'repo', 'create', target, '--public',
                '--description', '2026 美团年消费排名 · 交互式分位曲线与匿名样本', cwd=temp)
        url = 'https://github.com/' + target
        print(url)
        command('git', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
                'push', url + '.git', 'main:refs/heads/main', cwd=temp)
    endpoint = 'repos/' + target + '/pages'
    payload = json.dumps({'source': {'branch': 'main', 'path': '/docs'}})
    print('Configuring main /docs. If this fails, use ' + url + '/settings/pages')
    response = command('gh', 'api', '--hostname', 'github.com', '--method', 'POST', endpoint,
                       '--input', '-', body=payload)
    print('Pages build requested:', json.loads(response)['html_url'])


if __name__ == '__main__':
    main()
