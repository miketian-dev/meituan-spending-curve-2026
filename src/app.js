(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const text = (id, value) => { $(id).textContent = value; };
  const el = (tag, label = '') => {
    const item = document.createElement(tag);
    item.textContent = label;
    return item;
  };
  const {model, rows, csv} = JSON.parse($('payload').textContent);
  const {lo, hi, median, spending, percentile, axis} = createModel(model);
  const groups = {
    fit: '参与拟合', top: '显示 99%', review: '口径待核', member: '会员口径'
  };
  const matches = group => rows.filter(r => r.group === group);
  const fits = matches('fit'), tops = matches('top');
  const money = (n, digits = 0) => n.toLocaleString('zh-CN', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  });
  const pct = n => Number(n.toFixed(n < .1 && n > 0 ? 3 : 2)) + '%';
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const rankName = p => Math.abs(p - 50) < .005 ? '中位数' : '前 ' + pct(100 - p);
  const low = +fits[0].amount_cny, high = +fits[fits.length - 1].amount_cny;
  const first99 = +tops[0].amount_cny, last99 = +tops[tops.length - 1].amount_cny;
  const edge = 99.99;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const modes = [...document.querySelectorAll('[data-mode]')];
  const presets = [50, 90, 95, 99, 99.9, 99.99];
  const slider = $('range'), amount = $('amount'), chart = $('chart');
  let mode = 'spread', p = percentile(5000), custom = null;
  let activePointer = null, anim = null, layout = null;
  const ns = 'http://www.w3.org/2000/svg';
  const colors = {fit: '#394bca', tail: '#cb580d'};
  const phase = rank => rank > hi ? 'tail' : 'fit';

  function tag(name, props, content, parent = chart) {
    const s = document.createElementNS(ns, name);
    for (const [attr, value] of Object.entries(props)) s.setAttribute(attr, value);
    if (content !== undefined) s.textContent = content;
    parent.appendChild(s);
    return s;
  }

  function draw() {
    const w = Math.floor(chart.clientWidth), h = Math.floor(chart.clientHeight);
    if (w < 150 || h < 120) return;
    chart.replaceChildren();
    chart.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    const mobile = w < 500, narrow = w < 345;
    const left = mobile ? 46 : 57, right = w - 14, bottom = h - 40;
    const fitOnly = mode === 'fit', top = mode === 'top', spread = mode === 'spread';
    const domain = axis(mode);
    const x = rank => left + domain.offset(rank) * (right - left);
    const ymax = fitOnly ? 15500 : 88000;
    const y = value => bottom - (bottom - 14) * value / ymax;
    const label = (px, py, body, anchor = 'middle', cls = 'axis') =>
      tag('text', {x:px, y:py, 'text-anchor':anchor, class:cls}, body);
    const line = (x1,y1,x2,y2,stroke,attrs={}) =>
      tag('line', {x1,y1,x2,y2,stroke,...attrs});
    $('fitKey').hidden = top;
    $('tailKey').hidden = fitOnly;
    text('axisKey', spread ? '横轴为对数刻度' : '横轴为等距刻度');
    tag('title', {}, '2026 美团消费分位曲线');
    tag('desc', {}, '纵轴为人民币元。拟合区间为第 31 至 98 百分位，以上为外推。');
    label(left - 3, 12, '元 / 年', 'end');
    for (let v = 0; v <= ymax; v += fitOnly ? 3000 : 20000) {
      line(left, y(v), right, y(v), '#e7e9ef', {'stroke-dasharray':v ? '3 4' : 'none'});
      label(left - 8, y(v) + 4, v >= 10000 && !fitOnly ? (v / 10000) + '万' : money(v), 'end');
    }
    const ticks = spread ? (mobile ? [50,99,99.9,99.99] : [50,90,99,99.9,99.99]) :
      top ? (mobile ? [99,99.5,99.99] : [99,99.25,99.5,99.75,99.99]) :
        (mobile ? [lo,50,70,domain.max] : [lo,40,50,60,70,80,90,domain.max]);
    ticks.forEach((q,i) => {
      const align = i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
      label(x(q), bottom + 16, pct(spread ? 100 - q : q), align);
    });
    label((left + right) / 2, h - 3, spread ? '消费排名（前百分之几）' : '超过的用户比例');
    const defs = tag('defs', {});
    function segment(a,b,kind) {
      if (a >= b) return;
      const color = colors[kind], id = 'fill-' + kind;
      const gradient = tag('linearGradient', {id,x1:0,y1:0,x2:0,y2:1}, undefined, defs);
      for (const [offset,alpha] of [[0,.19],[1,.015]]) {
        tag('stop', {offset,'stop-color':color,'stop-opacity':alpha}, undefined, gradient);
      }
      // Sampling complementary ranks in log space resolves the steep upper tail.
      let path = '';
      for (let i=0;i<=420;i++) {
        const q = i === 420 ? b : 100 - (100-a) * Math.pow((100-b)/(100-a),i/420);
        path += (i ? 'L' : 'M') + x(q).toFixed(2) + ',' + y(spending(q)).toFixed(2);
      }
      tag('path', {d:path+'L'+x(b)+','+bottom+'L'+x(a)+','+bottom+'Z',fill:'url(#'+id+')'});
      tag('path', {d:path,fill:'none',stroke:color,'stroke-width':3.2,
        'stroke-linejoin':'round','stroke-linecap':'round',
        'stroke-dasharray':kind === 'fit' ? 'none' : '6 6'});
    }
    segment(domain.min, Math.min(domain.max,hi), 'fit');
    segment(Math.max(domain.min,hi), domain.max, 'tail');
    const guide = line(0,0,0,0,'#555975',{'stroke-dasharray':'3 4','stroke-opacity':.6});
    const occupied = [];
    function annotate(rank, dx, dy, anchor) {
      const xx = x(rank), yy = y(spending(rank));
      const body = rankName(rank) + '  ¥' + money(spending(rank));
      const lead = line(xx,yy,xx+dx,yy+dy-4,'#9397a4');
      const t = label(xx+dx, yy+dy, body, anchor, 'annotation');
      const len = t.getComputedTextLength();
      const start = anchor === 'end' ? xx+dx-len : anchor === 'middle' ? xx+dx-len/2 : xx+dx;
      const l = clamp(start,left-3,right+5-len);
      t.setAttribute('x',xx+dx+l-start);
      const base = yy+dy;
      if (occupied.some(o => base < o.base+19 && base > o.base-19 && l < o.r+5 && l+len > o.l-5)) {
        t.remove();
        lead.remove();
      } else {
        occupied.push({base,l,r:l+len});
      }
      tag('circle',{cx:xx,cy:yy,r:4.1,fill:colors[phase(rank)],stroke:'white','stroke-width':1.5});
    }
    const lead = mobile ? -15 : -33;
    if (fitOnly) {
      for (const q of [98,95,90]) annotate(q,lead,4,'end');
      annotate(80,-12,-13,'end');
      annotate(50,-8,-16,mobile?'middle':'end');
    } else {
      annotate(edge,lead,4,'end');
      annotate(99.9,lead,4,'end');
      if (top) {
        annotate(99,13,26,'start');
        annotate(99.5,-12,-23,mobile?'middle':'end');
        if (!mobile) annotate(99.95,lead,4,'end');
      } else if (spread) {
        annotate(99,12,14,'start');
        annotate(50,4,narrow?-63:-50,'start');
        annotate(90,16,5,'start');
      } else {
        annotate(99,lead,2,'end');
        annotate(50,-15,narrow?-73:-46,mobile?'middle':'end');
        annotate(90,-5,-10,'end');
      }
    }
    const marker = tag('g',{});
    tag('circle',{r:12,opacity:.16},undefined,marker);
    tag('circle',{r:7,stroke:'#fff','stroke-width':2.5},undefined,marker);
    layout = {domain, x, y, left, right, bottom, guide, marker};
    updateCursor();
  }

  function updateCursor() {
    if (!layout) return;
    const {domain, x, y, bottom, guide, marker} = layout;
    const valid = p !== null && p >= domain.min && p <= domain.max;
    guide.style.display = marker.style.display = valid ? '' : 'none';
    slider.value = valid ? Math.round(domain.offset(p)*10000) : p === null ? 0 : 10000;
    if (valid) {
      const xx = x(p), yy = y(spending(p));
      guide.setAttribute('x1',xx);
      guide.setAttribute('x2',xx);
      guide.setAttribute('y1',yy);
      guide.setAttribute('y2',bottom);
      marker.setAttribute('transform','translate('+xx+' '+yy+')');
      marker.setAttribute('fill',colors[phase(p)]);
    }
  }

  function update(editing=false) {
    const valid = p !== null && p <= edge;
    const n = custom !== null ? custom : valid ? spending(p) : null;
    const extrap = valid && p > hi;
    const label = valid ? rankName(p) : '超出范围';
    const status = valid ? (extrap ? '模型外推' : '区间拟合') : '暂不估算';
    const exact = custom !== null && rows.find(r => r.group !== 'review' && r.group !== 'member' && +r.amount_cny === custom);
    if (!editing && n !== null) amount.value = money(n,custom !== null && !Number.isInteger(n)?2:0);
    text('status', status);
    $('status').classList.toggle('warn', !valid || extrap);
    text('rankLabel',valid?'预计超过的用户比例':'输入提示');
    text('percentile',valid?pct(p):'超出范围');
    $('percentile').classList.toggle('long',!valid);
    text('rangeRank',label);
    text('multiple',valid?(n / median).toFixed(n < median ? 2 : 1)+' 倍':'—');
    text('monthly',n !== null?'¥'+money(n/12):'—');
    const hint = valid ? '仅在本机计算，不上传输入金额。' : '请输入 '+money(low,2)+' 至 '+money(spending(edge))+' 元。';
    text('entryNote',hint);
    amount.setAttribute('aria-invalid',String(!valid));
    slider.setAttribute('aria-valuetext',valid?label+'，年消费约 '+money(n)+' 元':hint);
    const matched = exact ? '该金额的报告原文显示超过 '+exact.display_pct+'%。' : '';
    const note = !valid ? '超出当前模型展示范围。可继续查看下方样本中的报告原始读数。' :
      extrap ? '虚线为模型外推。年报只显示整数，现有记录无法验证前 1% 内的精确排名。' :
        '实线来自 38 条报告的拟合。报告只显示整数，估算值与个别报告可能有差异。';
    text('context',matched+note);
    for (const item of $('ranks').children) {
      item.setAttribute('aria-pressed',String(valid && Math.abs(p-Number(item.dataset.p)) < .0001));
    }
    updateCursor();
  }

  function setMode(next) {
    mode = next;
    for (const item of modes) item.setAttribute('aria-pressed',String(item.dataset.mode===mode));
    draw();
  }

  function announce() {
    text('message',slider.getAttribute('aria-valuetext')+'。'+$('status').textContent);
  }

  function select(rank) {
    p = rank;
    custom = null;
    if (rank < axis(mode).min || rank > axis(mode).max) setMode('spread');
    update();
  }

  function stop() {
    if (anim !== null) cancelAnimationFrame(anim);
    anim = null;
    text('playLabel','播放');
    $('playIcon').setAttribute('d','M4 2L16 9L4 16Z');
  }

  function togglePlay() {
    if (anim !== null) {stop();announce();return;}
    const stops = mode === 'top' ? [99,99.5,99.9,99.95,edge] :
      mode === 'fit' ? [lo,50,70,80,90,95,hi] : [lo,50,80,90,95,hi,99,99.9,edge];
    const start = performance.now();
    text('playLabel','暂停');
    $('playIcon').setAttribute('d','M3 2H7V16H3ZM11 2H15V16H11Z');
    function tick(now) {
      const elapsed = Math.max(0,now-start)/1550;
      const i = Math.floor(elapsed);
      if (i >= stops.length-1) {select(stops[stops.length-1]);stop();announce();return;}
      const t = clamp((elapsed-i)/.78,0,1);
      const u = reduce.matches ? Math.floor(t) : t*t*(3-2*t);
      const a = stops[i], b = stops[i+1];
      select(u === 1 ? b : 100-(100-a)*Math.pow((100-b)/(100-a),u));
      anim = requestAnimationFrame(tick);
    }
    anim = requestAnimationFrame(tick);
  }

  for (const item of modes) item.addEventListener('click',()=>{
    stop();
    const target = axis(item.dataset.mode);
    p = clamp(p ?? 50,target.min,target.max);
    custom = null;
    setMode(item.dataset.mode);
    update();
    announce();
  });
  $('play').addEventListener('click',togglePlay);
  document.addEventListener('visibilitychange',()=>{ if(document.hidden) stop(); });
  amount.addEventListener('focus',()=>{stop();amount.select();});
  document.querySelector('.field svg').addEventListener('click',()=>amount.focus());
  amount.addEventListener('input',()=>{
    const raw = amount.value.trim().replace(/[，,]/g,'');
    const n = /^\d+(?:\.\d{0,2})?$/.test(raw) ? Number(raw) : null;
    custom = n;
    p = n === null || n < low || n > Math.round(spending(edge)) ? null : Math.min(edge,percentile(n));
    if (p !== null && (p < axis(mode).min || p > axis(mode).max)) setMode('spread');
    update(true);
  });
  amount.addEventListener('blur',()=>{
    if (p !== null) update();
    announce();
  });
  amount.addEventListener('keydown',event=>{ if(event.key==='Enter') amount.blur(); });
  slider.addEventListener('input',()=>{
    stop();
    select(axis(mode).rank(+slider.value/10000));
  });
  slider.addEventListener('change',announce);
  function pointer(e) {
    const {left,right,domain} = layout;
    const at = clamp((e.clientX-chart.getBoundingClientRect().left-left)/(right-left),0,1);
    select(domain.rank(at));
  }
  chart.addEventListener('pointerdown',e=>{
    if (!layout || e.button!==0 || !e.isPrimary) return;
    stop();
    activePointer=e.pointerId;
    chart.setPointerCapture(e.pointerId);
    pointer(e);
  });
  chart.addEventListener('pointermove', e=>{ if(activePointer===e.pointerId) pointer(e); });
  function release(e) {
    if(activePointer===e.pointerId){activePointer=null;announce();}
  }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) chart.addEventListener(event,release);

  for (const q of presets) {
    const card = el('button');
    card.dataset.p=q;
    if(q>hi) card.classList.add('predict');
    card.append(el('span',rankName(q)),el('b','¥'+money(spending(q))),
      el('small',(q>hi?'外推':'拟合')+' · '+(spending(q)/median).toFixed(1)+' 倍'));
    card.addEventListener('click',()=>{
      stop();
      select(q);
      announce();
      if(chart.getBoundingClientRect().top < 0) document.querySelector('.explorer').scrollIntoView({block:'start'});
    });
    $('ranks').appendChild(card);
  }

  let page = 0, direction = 1;
  const perPage = 8;
  function table() {
    const selected = $('group').value;
    const filtered = selected === 'all' ? rows.slice() : matches(selected);
    if(direction === -1) filtered.reverse();
    const pages = Math.ceil(filtered.length/perPage);
    $('tbody').replaceChildren();
    for (const r of filtered.slice(page*perPage,(page+1)*perPage)) {
      const tr = el('tr');
      const cells = ['¥'+money(+r.amount_cny,2),r.display_pct+'%',groups[r.group],r.source,r.note || '—'];
      cells.forEach((v,i)=>{
        const td = el('td',v);
        if (i>=3) td.classList.add('wide');
        tr.appendChild(td);
      });
      $('tbody').appendChild(tr);
    }
    text('matchCount',filtered.length+' 条');
    text('pageLabel','第 '+(page+1)+' / '+pages+' 页');
    text('order',direction===1?'↑':'↓');
    $('prev').disabled=page===0;
    $('next').disabled=page+1>=pages;
  }
  $('prev').addEventListener('click',()=>{if(page>0)page--;table();});
  $('next').addEventListener('click',()=>{page++;table();});
  $('sort').addEventListener('click',()=>{direction*=-1;page=0;table();});
  $('group').addEventListener('change',()=>{page=0;table();});
  $('download').href='data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+csv);
  text('total',rows.length);
  text('fitCount',fits.length);
  text('highest98','¥'+money(high,2));
  text('lowest99','¥'+money(first99,2));
  text('gapLabel','相差 '+money(first99-high,2)+' 元');
  text('tailNote','在同一口径且消费越高排名不降的假设下，显示 99% 的分界落在这两个金额之间。'+tops.length+' 条明确写作“美团用户”的 99% 记录从 '+money(first99,2)+' 元到 '+money(last99,2)+' 元。平台取整和封顶规则未知，无法仅凭 99% 分辨高消费用户的具体名次。');
  text('dataNote','按采集者提供的 2026 年报批次归档。'+rows.filter(r=>r.source==='截图').length+' 条来自截图，其余来自文字转录，部分年份及真伪无法独立核实。相同金额和排名只计一次。这些记录来自主动分享，无法按发帖量推算用户比例。');
  text('modelNote','采用三参数威布尔分布，等权拟合 '+fits.length+' 个“美团用户”的整数排名。其余 '+tops.length+' 条 99% 读数、'+matches('member').length+' 条会员记录与 '+matches('review').length+' 条待核记录单列。式中 p 是 0 到 1 之间的累计比例，计算结果单位为元。');
  text('formula','Q(p) = '+model.shift.toFixed(3)+' + '+model.scale.toFixed(3)+' × [−ln(1−p)]^(1/'+model.shape.toFixed(6)+')');
  table();
  draw();
  update();
  new ResizeObserver(draw).observe(chart);
  if(document.fonts) document.fonts.ready.then(draw);
})();
