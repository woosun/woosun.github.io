(function () {
  'use strict';
  var root = document.querySelector('[data-eg-how]');
  if (!root || !root.animate || !window.IntersectionObserver) return;

  // 장면마다: 차례로 일어나는 일(e = 이어지는 선들, t = 그때의 설명)
  var SCENES = JSON.parse(document.getElementById('flow-scenes').textContent);
  var STEP = 1100, TRAVEL = 850, HOLD = 2000;

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var stage = root.querySelector('.eg-stage'), now = root.querySelector('.eg-now'), pauseBtn = root.querySelector('.eg-pause');
  var nodes = {}, shown = function (el) { return getComputedStyle(el).display !== 'none'; };
  root.querySelectorAll('.eg-node').forEach(function (n) { nodes[n.getAttribute('data-n')] = n; });
  var items = [].slice.call(root.querySelectorAll('.eg-scene')).filter(shown);
  var order = items.map(function (li) { return li.getAttribute('data-scene'); });
  root.style.setProperty('--eg-n', order.length);
  root.classList.add('eg-js');
  if (reduced) root.classList.add('eg-reduced'); else root.classList.add('eg-anim');

  var NS = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'eg-lines'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<defs><marker id="eg-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0.8L7.4 4L0 7.2z"/></marker></defs>';
  stage.appendChild(svg);

  var cur = 0, timers = [], anims = [], userPaused = false, visible = false, paths = {}, curves = {};
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }
  function stopAll() {
    timers.forEach(clearTimeout); timers = [];
    anims.forEach(function (a) { try { a.cancel(); } catch (e) {} }); anims = [];
    stage.querySelectorAll('.eg-dot').forEach(function (d) { d.remove(); });
  }
  function narrow() { return getComputedStyle(stage).display !== 'grid'; }
  function box(el) {
    var s = stage.getBoundingClientRect(), r = el.getBoundingClientRect();
    return { l: r.left - s.left, r: r.right - s.left, t: r.top - s.top, b: r.bottom - s.top };
  }
  // 조절점을 가운데 두어야 화살촉이 끝을 향한다
  function line(p, q) { var m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; return [p, m, m, q]; }
  // 두 상자를 잇는 곡선의 네 점
  function route(a, b, isNarrow) {
    var xOv = Math.min(a.r, b.r) - Math.max(a.l, b.l), yOv = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    var cx = function (o) { return (o.l + o.r) / 2; }, cy = function (o) { return (o.t + o.b) / 2; };
    var p1, p2, d;
    if (yOv > 8 && xOv <= 0) {                       // 나란히
      var y = (Math.max(a.t, b.t) + Math.min(a.b, b.b)) / 2, ltr = a.l < b.l;
      p1 = [ltr ? a.r : a.l, y]; p2 = [ltr ? b.l : b.r, y];
      return line(p1, p2);
    }
    if (xOv > 8) {                                   // 위아래
      var down = a.t < b.t, x = (Math.max(a.l, b.l) + Math.min(a.r, b.r)) / 2;
      if (isNarrow) x = Math.max(x, Math.min(Math.min(a.r, b.r) - 16, 80)); // 칸 이름 글자를 피한다
      p1 = [x, down ? a.b : a.t]; p2 = [x, down ? b.t : b.b];
      if (!isNarrow && Math.abs(p2[1] - p1[1]) > 40) { // 같은 줄에서 한 칸 건너: 왼쪽으로 돌아간다
        p1 = [a.l, cy(a)]; p2 = [b.l, cy(b)];
        return [p1, [p1[0] - 34, p1[1]], [p2[0] - 34, p2[1]], p2];
      }
      return line(p1, p2);
    }
    if (isNarrow) {
      var dn = a.t < b.t; p1 = [cx(a), dn ? a.b : a.t]; p2 = [cx(b), dn ? b.t : b.b]; d = (p2[1] - p1[1]) / 2;
      return [p1, [p1[0], p1[1] + d], [p2[0], p2[1] - d], p2];
    }
    var lr = a.l < b.l; p1 = [lr ? a.r : a.l, cy(a)]; p2 = [lr ? b.l : b.r, cy(b)]; d = (p2[0] - p1[0]) / 2;
    return [p1, [p1[0] + d, p1[1]], [p2[0] - d, p2[1]], p2];
  }
  function at(c, t) {
    var u = 1 - t, k = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [k[0] * c[0][0] + k[1] * c[1][0] + k[2] * c[2][0] + k[3] * c[3][0], k[0] * c[0][1] + k[1] * c[1][1] + k[2] * c[2][1] + k[3] * c[3][1]];
  }
  function sceneNodes(steps) {
    var set = {};
    steps.forEach(function (s) { s.e.forEach(function (e) { set[e[0]] = set[e[1]] = true; }); });
    return set;
  }
  function layout(name) {
    var steps = SCENES[name], inScene = sceneNodes(steps), isNarrow = narrow();
    Object.keys(nodes).forEach(function (k) { nodes[k].classList.toggle('is-dim', !inScene[k]); nodes[k].classList.remove('is-on', 'is-hit'); });
    root.querySelectorAll('.eg-col').forEach(function (col) {
      col.classList.toggle('is-empty', !col.querySelector('.eg-node:not(.is-dim)'));
    });
    svg.querySelectorAll('path.eg-edge').forEach(function (p) { p.remove(); });
    paths = {}; curves = {};
    steps.forEach(function (s) { s.e.forEach(function (e) {
      var key = e[0] + '>' + e[1];
      if (paths[key]) return;
      var c = route(box(nodes[e[0]]), box(nodes[e[1]]), isNarrow);
      // 화살촉이 상자에 묻히지 않게 끝을 조금 줄인다
      var end = at(c, 0.985), p = document.createElementNS(NS, 'path');
      p.setAttribute('class', 'eg-edge is-in'); p.setAttribute('marker-end', 'url(#eg-arrow)');
      p.setAttribute('d', 'M' + c[0] + ' C' + c[1] + ' ' + c[2] + ' ' + end);
      svg.appendChild(p); paths[key] = p; curves[key] = c;
    }); });
  }
  function hit(k) {
    var n = nodes[k]; n.classList.add('is-on'); n.classList.remove('is-hit'); void n.offsetWidth; n.classList.add('is-hit');
  }
  function say(i, text) {
    now.classList.add('is-out');
    later(function () { now.innerHTML = ''; var b = document.createElement('b'); b.textContent = i; now.appendChild(b); now.appendChild(document.createTextNode(text)); now.classList.remove('is-out'); }, reduced ? 0 : 160);
  }
  function fly(key) {
    var c = curves[key], dot = document.createElement('i'), frames = [], N = 20;
    dot.className = 'eg-dot';
    for (var i = 0; i <= N; i++) {
      var t = i / N, s = t * t * (3 - 2 * t), p = at(c, s);
      frames.push({ transform: 'translate(' + p[0].toFixed(1) + 'px,' + p[1].toFixed(1) + 'px)', opacity: (i === 0 || i === N) ? 0 : 1, offset: t });
    }
    stage.appendChild(dot);
    var a = dot.animate(frames, { duration: TRAVEL, easing: 'linear', fill: 'forwards' });
    anims.push(a);
    a.onfinish = function () { dot.remove(); };
  }
  function mark(name) {
    items.forEach(function (li) { var on = li.getAttribute('data-scene') === name; li.classList.toggle('is-cur', on); li.querySelector('.eg-tab').setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function showAll(name) {            // 움직임 없이 한 번에 다 보이기
    var steps = SCENES[name];
    layout(name); mark(name);
    steps.forEach(function (s) { s.e.forEach(function (e) { nodes[e[0]].classList.add('is-on'); nodes[e[1]].classList.add('is-on'); paths[e[0] + '>' + e[1]].classList.add('is-done'); }); });
    now.textContent = items[order.indexOf(name)].querySelector('.eg-scene-d').textContent;
  }
  function play(name) {
    stopAll();
    if (reduced) { showAll(name); return; }
    var steps = SCENES[name], total = steps.length * STEP + HOLD;
    layout(name); mark(name);
    var bar = items[order.indexOf(name)].querySelector('.eg-tab-bar');
    anims.push(bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: total, easing: 'linear' }));
    steps[0].e.forEach(function (e) { hit(e[0]); });
    steps.forEach(function (s, i) {
      later(function () {
        say(i + 1, s.t);
        s.e.forEach(function (e) { fly(e[0] + '>' + e[1]); });
      }, i * STEP + 250);
      later(function () {
        s.e.forEach(function (e) { paths[e[0] + '>' + e[1]].classList.add('is-done'); hit(e[1]); });
      }, i * STEP + 250 + TRAVEL - 60);
    });
    later(function () { cur = (cur + 1) % order.length; play(order[cur]); }, total + 250);
  }

  function running() { return visible && !userPaused && !reduced; }
  function sync() { if (running()) play(order[cur]); else { stopAll(); showAll(order[cur]); } }
  items.forEach(function (li, i) {
    li.querySelector('.eg-tab').addEventListener('click', function () {
      cur = i;
      if (running() || reduced) play(order[cur]); else { stopAll(); showAll(order[cur]); }
    });
  });
  pauseBtn.addEventListener('click', function () {
    userPaused = !userPaused;
    pauseBtn.textContent = userPaused ? '다시 재생' : '멈춤';
    pauseBtn.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
    sync();
  });
  new IntersectionObserver(function (en) { visible = en[0].isIntersecting; sync(); }, { threshold: 0.25 }).observe(stage);
  var w = 0;
  if (window.ResizeObserver) new ResizeObserver(function () {
    var nw = Math.round(stage.getBoundingClientRect().width);
    if (nw === w) return; w = nw;
    if (running()) play(order[cur]); else showAll(order[cur]);
  }).observe(root);
  showAll(order[0]);
  if (!reduced) now.textContent = '';
})();
