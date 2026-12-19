// dim7.jp のアクセスカウンター（訪問者全員の合計）。
// POST /hit  : 1 増やして新しい値を返す
// GET  /count: 今の値を返す（増やさない）
// 値は Durable Object 1 個に入れていて、同時アクセスでも数え漏れしない。
// フォルダ名が _ で始まるので、GitHub Pages（Jekyll）では公開されない。

const ALLOWED_ORIGINS = ['https://dim7.jp', 'http://localhost:8787'];

export class Counter {
    constructor(state) {
        this.storage = state.storage;
    }

    async fetch(request) {
        let count = (await this.storage.get('count')) || 0;
        if (request.method === 'POST') {
            count += 1;
            await this.storage.put('count', count);
        }
        return Response.json({ count });
    }
}

function cors(origin) {
    const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
    return {
        'Access-Control-Allow-Origin': allow,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Vary': 'Origin',
        'Cache-Control': 'no-store'
    };
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        const headers = cors(request.headers.get('Origin') || '');

        if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

        const isHit = url.pathname === '/hit' && request.method === 'POST';
        const isCount = url.pathname === '/count' && request.method === 'GET';
        if (!isHit && !isCount) return new Response('Not found', { status: 404, headers });

        // ブラウザ以外からの水増しをある程度防ぐ（Origin は偽装できるので完全ではない）
        if (isHit && !ALLOWED_ORIGINS.includes(request.headers.get('Origin') || '')) {
            return new Response('Forbidden', { status: 403, headers });
        }

        const stub = env.COUNTER.get(env.COUNTER.idFromName('top'));
        const res = await stub.fetch(new Request('https://counter/', { method: request.method }));
        const body = await res.text();
        return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
    }
};
