"""Fit the rank curve and package a self-contained GitHub Pages document."""
import argparse
import csv
import io
import json
import re
from pathlib import Path

import numpy as np
from scipy.optimize import least_squares

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'docs/index.html'


def load_rows():
    text = (ROOT / 'data/samples.csv').read_text(encoding='utf-8-sig')
    rows = list(csv.DictReader(io.StringIO(text)))
    seen = set()
    for r in rows:
        if r['report_year'] != '2026':
            raise ValueError('This release only accepts the 2026 report cohort')
        a, p = float(r['amount_cny']), int(r['display_pct'])
        if not np.isfinite(a) or a <= 0 or not 0 < p <= 99 or (a, p) in seen:
            raise ValueError(f'Invalid or duplicate observation: {r}')
        seen.add((a, p))
        group = {'用户': 'top' if p == 99 else 'fit', '会员': 'member',
                 '未完整显示': 'review'}[r['population']]
        if group != r['group'] or r['source'] not in {'截图', '文字转录'}:
            raise ValueError(f'Check classification: {r}')
        if any(s.lstrip().startswith(('=', '+', '@', '-')) for s in r.values()):
            raise ValueError('CSV fields must contain plain values')
    return sorted(rows, key=lambda r: float(r['amount_cny'])), text


def fit(rows):
    a, p = np.array([(float(r['amount_cny']), int(r['display_pct']))
                     for r in rows if r['group'] == 'fit']).T

    def residuals(v):
        scale, shape, shift = v
        return -100 * np.expm1(-((a - shift) / scale)**shape) - p

    result = least_squares(residuals, [950, .5, 10],
                           bounds=([1, 0, -200], [3000, 5, a.min() - .1]),
                           xtol=1e-12, ftol=1e-13, gtol=1e-12)
    if not result.success:
        raise RuntimeError(result.message)
    return {'scale': round(result.x[0], 6), 'shape': round(result.x[1], 9),
            'shift': round(result.x[2], 6), 'lo': int(p.min()), 'hi': int(p.max())}


def build():
    rows, csv_text = load_rows()
    args = {'model': fit(rows), 'rows': rows, 'csv': csv_text}
    payload = json.dumps(args, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    source = ROOT / 'src'
    read = lambda name: (source / name).read_text(encoding='utf-8')
    template = read('page.html')
    blocks = {'CSS': read('style.css'), 'PAYLOAD': payload,
              'JS': read('model.js') + '\n' + read('app.js')}
    return re.sub(r'@@([A-Z]+)@@', lambda m: blocks[m[1]], template)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    check = parser.parse_args().check
    document = build().encode('utf-8')
    if check:
        if not OUT.exists() or OUT.read_bytes() != document:
            raise SystemExit('Rebuild docs/index.html with python scripts/build.py')
    else:
        OUT.parent.mkdir(exist_ok=True)
        OUT.write_bytes(document)
        (OUT.parent / '.nojekyll').touch()
    print(f'{OUT.name}: {len(document):,} bytes')
