const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const createModel = require('../src/model.js');
const html = fs.readFileSync(__dirname + '/../docs/index.html', 'utf8');
const {model,rows,csv} = JSON.parse(html.match(/<script id="payload" type="application\/json">(.+?)<\/script>/s)[1]);
const {percentile, spending, axis} = createModel(model);

test('2026 数据集和页面快照一致', () => {
  assert.equal(csv,fs.readFileSync(__dirname + '/../data/samples.csv','utf8'));
  assert.equal(rows.length,55);
  assert(rows.every(r => r.report_year === '2026'));
  assert.equal(new Set(rows.map(r=>r.amount_cny+'-'+r.display_pct)).size,55);
  const count = key=>rows.filter(r=>r.group===key).length;
  assert.deepEqual(['fit','top','member','review'].map(count), [38,13,3,1]);
  assert.equal(Math.max(...rows.filter(r=>r.group==='fit').map(r=>+r.amount_cny)),14931.48);
  assert.equal(Math.min(...rows.filter(r=>r.group==='top').map(r=>+r.amount_cny)),17373.57);
});

test('消费门槛和超越比例互为反函数', () => {
  for(let i=3100; i<=9999; i++){
    const p=i/100;
    assert(Math.abs(percentile(spending(p))-p)<1e-9);
    assert(spending(p)>spending(p-.01));
  }
  assert.throws(()=>spending(100), RangeError);
  assert.throws(()=>percentile(-1), RangeError);
  assert.deepEqual([50,90,95,98,99,99.9,99.99].map(p=>Math.round(spending(p))),
                   [451,4821,8219,14140,19708,45020,80934]);
});

test('四种视图的拖动和绘图使用同一套坐标', () => {
  for (const mode of ['all','fit','spread','top']) {
    const scale = axis(mode);
    const bounds = mode === 'fit' ? [31,98] : mode === 'top' ? [99,99.99] : [31,99.99];
    assert.deepEqual([scale.rank(0),scale.rank(1)],bounds);
    for (let t=0;t<=1;t+=.001) {
      assert(Math.abs(scale.offset(scale.rank(t))-t)<1e-9);
    }
  }
});

test('文档不依赖远程资源或数据上报', () => {
  assert(!/<(?:script|link|img|iframe)[^>]+(?:src|href)="https?:/i.test(html));
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage/.test(html));
  assert(!/@@[A-Z]+@@/.test(html));
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
});
