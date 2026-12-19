// dim7.jp トップページの動き: 作品一覧と更新履歴の描画、アクセスカウンター、マウスの星
(function () {
    var lang = document.documentElement.lang === 'en' ? 'en' : 'ja';
    var T = {
        ja: {
            published: function (name) { return '「' + name + '」を公開しました。'; },
            first: 'はじめまして！ゆっくりしていってね。',
            kiriban: function (n) { return '★おめでとう！キリ番 ' + n + ' を踏みました！★'; }
        },
        en: {
            published: function (name) { return 'Opened "' + name + '".'; },
            first: 'Nice to meet you! Make yourself at home.',
            kiriban: function (n) { return '*** Congratulations! You hit lucky number ' + n + '! ***'; }
        }
    }[lang];

    var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var NEW_DAYS = 30;

    function fmt(d) { return d.replace(/-/g, '/'); }
    function isNew(d) { return (Date.now() - new Date(d + 'T00:00:00').getTime()) / 864e5 <= NEW_DAYS; }
    function el(tag, attrs, text) {
        var e = document.createElement(tag);
        if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
        if (text != null) e.textContent = text;
        return e;
    }
    function newMark() { return el('span', { 'class': 'new' }, 'NEW!'); }

    // ---------- 作品コーナー ----------
    var works = (window.DIM7_WORKS || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var tbody = document.getElementById('works-list');
    if (tbody) {
        works.forEach(function (w) {
            var t = w[lang];
            var tr = el('tr');
            var name = el('td', { 'class': 'name' });
            name.appendChild(el('a', { href: w.url }, t.name));
            if (isNew(w.date)) name.appendChild(newMark());
            tr.appendChild(name);
            tr.appendChild(el('td', { 'class': 'desc' }, t.desc));
            tr.appendChild(el('td', { 'class': 'date' }, fmt(w.date)));
            tbody.appendChild(tr);
        });
    }

    // ---------- 更新履歴 ----------
    var news = works.map(function (w) { return { date: w.date, text: T.published(w[lang].name), url: w.url }; })
        .concat((window.DIM7_NEWS || []).map(function (n) { return { date: n.date, text: n[lang] }; }))
        .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var list = document.getElementById('news-list');
    if (list) {
        news.forEach(function (n) {
            var row = el('div');
            row.appendChild(el('dt', null, fmt(n.date)));
            var dd = el('dd');
            if (n.url) dd.appendChild(el('a', { href: n.url }, n.text));
            else dd.textContent = n.text;
            if (isNew(n.date)) dd.appendChild(newMark());
            row.appendChild(dd);
            list.appendChild(row);
        });
    }
    if (news.length) {
        document.querySelectorAll('[data-last-updated]').forEach(function (e) { e.textContent = fmt(news[0].date); });
    }

    // ---------- アクセスカウンター（訪問者全員の合計。数えるのは _workers/counter の Worker） ----------
    // 同じタブで開いている間（セッション中）は1回だけ数え、再読み込みでは増やさない。
    var COUNTER_URL = 'https://dim7-counter.ormant-orge.workers.dev';
    var counter = document.getElementById('counter');
    var kiri = document.getElementById('kiriban');
    function showMessage(msg) { if (kiri && msg) { kiri.textContent = msg; kiri.hidden = false; } }

    var counted = false, firstVisit = false;
    try { counted = sessionStorage.getItem('dim7-counted') === '1'; } catch (e) {}
    try {
        firstVisit = !localStorage.getItem('dim7-visited');
        localStorage.setItem('dim7-visited', '1');
    } catch (e) {}

    if (counter && window.fetch) {
        fetch(COUNTER_URL + (counted ? '/count' : '/hit'), { method: counted ? 'GET' : 'POST' })
            .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
            .then(function (data) {
                var n = data.count;
                counter.textContent = ('000000' + n).slice(-6);
                if (!counted) {
                    try { sessionStorage.setItem('dim7-counted', '1'); } catch (e) {}
                    var s = String(n);
                    if (n % 100 === 0 || (s.length >= 2 && /^(\d)\1+$/.test(s))) showMessage(T.kiriban(n));
                    else if (firstVisit) showMessage(T.first);
                }
            })
            .catch(function () { counter.textContent = '??????'; });
    }

    // ---------- マウスについてくる星 ----------
    if (!reduceMotion && window.matchMedia && window.matchMedia('(pointer: fine)').matches) {
        var STARS = ['☆', '★', '✦'], COLORS = ['#ffff66', '#ff99ff', '#66ccff', '#ffffff'], last = 0;
        document.addEventListener('mousemove', function (e) {
            var now = Date.now();
            if (now - last < 60) return;
            last = now;
            var s = el('span', { 'class': 'sparkle', 'aria-hidden': 'true' }, STARS[Math.floor(Math.random() * STARS.length)]);
            s.style.left = (e.clientX + 8) + 'px';
            s.style.top = (e.clientY + 8) + 'px';
            s.style.color = COLORS[Math.floor(Math.random() * COLORS.length)];
            document.body.appendChild(s);
            setTimeout(function () { s.remove(); }, 800);
        });
    }

    // ---------- 言語リンク: 選んだ言語を覚えて、トップの自動振り分けより優先する ----------
    document.querySelectorAll('a[data-lang]').forEach(function (a) {
        a.addEventListener('click', function () {
            try { localStorage.setItem('dim7-lang', a.getAttribute('data-lang')); } catch (e) {}
        });
    });
})();
