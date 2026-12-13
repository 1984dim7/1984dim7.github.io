// トップページに載せる作品の一覧。
// 作品を足すときはここに1件追加するだけで、日本語版・英語版の「作品コーナー」と「更新履歴」の両方に出る。
// date: 公開日 (YYYY-MM-DD)。新しい順に並べ替えるので順番は気にしなくてよい。
// note: その作品の補足（任意）。
window.DIM7_WORKS = [
    {
        url: '/choirprint/', date: '2026-12-11', cat: 'sound',
        ja: { name: 'Choirprint', desc: 'アカペラや合唱、コーラスを声部ごとに分けて、最大7本のWAVとMIDIにするプラグイン。オフライン処理、VST3・AU（Mac／Windows）。' },
        en: { name: 'Choirprint', desc: 'Splits a cappella choirs and backing vocals into up to 7 per-voice WAV stems and MIDI. Offline VST3 / AU plugin for macOS and Windows.' }
    },
    {
        url: 'https://dim7.base.shop/items/167205759', date: '2026-12-03', cat: 'pedal',
        ja: { name: 'Crystal Crunch', desc: '透明なケースに入った、文字通りトランスペアレント系のオーバードライブ・ペダル。ONにすると四隅のLEDが光ります。' },
        en: { name: 'Crystal Crunch', desc: 'A transparent overdrive in a literally transparent case. The four corner LEDs light up when it is on.' }
    },
    {
        url: '/beatles/', date: '2026-12-04', cat: 'music',
        ja: { name: '結局誰が歌ってるの？', desc: 'ビートルズの各パートを誰が歌っているのか。音源分離・文献・耳の分析を合わせて確率で検証します。' },
        en: { name: 'Who Sings Which Part?', desc: 'Which Beatle sings which part, worked out as probabilities with cited evidence.' }
    },
    {
        url: '/FormantForge/', date: '2026-11-29', cat: 'sound',
        ja: { name: 'FormantForge', desc: '3Dの物体を形作って、それを叩いて鳴らす物理モデリング・シンセ／エフェクト。VST3・AU・iPad対応。' },
        en: { name: 'FormantForge', desc: 'Sculpt a 3D object and play it. A physical-modelling synth and resonator FX (VST3 / AU / iPad).' }
    },
    {
        url: '/yozoradar/', date: '2026-11-28', cat: 'sky',
        ja: { name: 'Yozoradar', desc: '地球上のどこからでも、星空と夕焼けを3Dで眺められる観測所。' },
        en: { name: 'Yozoradar', desc: 'A 3D observatory for stargazing and sunsets anywhere on Earth.' }
    },
    {
        url: '/jazz-advancements/', date: '2026-11-28', cat: 'music',
        ja: { name: 'ジャズ実績ツリー', desc: 'ジャズ名盤300枚を「実績」の地図に。Kind of Blue から順に聴き進めるロードマップです。' },
        en: { name: 'Jazz Advancements', desc: '300 classic jazz albums laid out as an achievements map. Start from Kind of Blue.' }
    },
    {
        url: '/pedals/', date: '2026-10-24', cat: 'sound',
        ja: { name: 'Water Wobble', desc: 'アナログ・コーラス／ビブラートのペダル。ブラウザでツマミを回して、3Dでくるくる眺められます。' },
        en: { name: 'Water Wobble', desc: 'An analog chorus / vibrato pedal. Turn the knobs in your browser and spin it in 3D.' }
    },
    {
        url: '/synth/', date: '2026-07-08', cat: 'sound',
        ja: { name: 'ORGANON', desc: 'ブラウザで弾けるシンセサイザー。' },
        en: { name: 'ORGANON', desc: 'A synthesizer you can play in the browser.' }
    },
    {
        url: '/key-image/', date: '2026-03-26', cat: 'music',
        ja: { name: '調とイメージの考察', desc: '各調性（キー）が持つ色彩や感覚的なイメージについての音楽理論コラム。' },
        en: { name: 'Tonality & Key Color', desc: 'A music theory column on the colors and moods of each key.' }
    },
    {
        url: '/owarai/', date: '2025-12-16', cat: 'fun',
        ja: { name: 'お笑い16タイプ診断', desc: 'あなたの笑いのツボを16タイプで診断。友達と結果を見せ合おう。' },
        en: { name: 'Humor 16 Type Test', desc: 'Find out which of 16 humor types you are. (Japanese only)' }
    },
    {
        url: '/c5vis/', date: '2025-09-12', cat: 'music',
        ja: { name: 'Circle of Fifths Visualizer', desc: '音楽ファイルを読み込むと、鳴っている音に合わせて五度圏が光ります。' },
        en: { name: 'Circle of Fifths Visualizer', desc: 'Load an audio file and watch the circle of fifths light up with the music.' }
    },
    {
        url: '/Digital/', date: '2025-09-12', cat: 'sound',
        ja: { name: 'Digital Clock Synthesizer', desc: 'デジタル時計の hh:mm:ss を整数比として読み、純正律で鳴らすシンセ。' },
        en: { name: 'Digital Clock Synthesizer', desc: 'Reads hh:mm:ss as integer ratios and plays them in just intonation.' }
    },
    {
        url: '/clock/', date: '2025-09-12', cat: 'sound',
        ja: { name: 'Clock Harmonizer', desc: 'アナログ時計の文字盤に12音を割り当て、3本の針がハーモニーを奏でます。' },
        en: { name: 'Clock Harmonizer', desc: 'The 12 pitches mapped onto a clock face. The three hands play a shifting chord.' }
    }
];

// 作品以外の更新履歴（サイト自体のお知らせ）
window.DIM7_NEWS = [
    { date: '2026-12-04', ja: 'トップページを全面リニューアルしました。', en: 'Renewed the top page.' },
    { date: '2025-09-12', ja: 'ホームページを開設しました。', en: 'Opened this homepage.' }
];
