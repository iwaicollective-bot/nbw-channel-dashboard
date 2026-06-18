const REPO = 'iwaicollective-bot/nbw-channel-dashboard';
// GH_TOKEN は Cloudflare Pages の環境変数に設定すること

function b64DecodeUtf8(b64) {
  const binary = atob(b64.replace(/\n/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

function b64EncodeUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  bytes.forEach(b => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

async function ghGet(path, token) {
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}?ref=main`, {
    headers: {
      Authorization: `token ${token}`,
      'User-Agent': 'nbw-channel-bot',
      Accept: 'application/vnd.github.v3+json',
    },
  });
  const data = await res.json();
  if (!data.content) throw new Error(`ghGet failed: ${path} - ${JSON.stringify(data)}`);
  return { text: b64DecodeUtf8(data.content), sha: data.sha };
}

async function ghPut(path, content, sha, message, token) {
  const encoded = b64EncodeUtf8(typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  const res = await fetch(`https://api.github.com/repos/${REPO}/contents/${path}`, {
    method: 'PUT',
    headers: {
      Authorization: `token ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'nbw-channel-bot',
      Accept: 'application/vnd.github.v3+json',
    },
    body: JSON.stringify({
      message,
      content: encoded,
      sha,
      branch: 'main',
      committer: { name: 'NBW Channel Bot', email: 'bot@iwaicollective.com' },
    }),
  });
  const result = await res.json();
  if (!result.content) throw new Error(`ghPut failed: ${path} - ${JSON.stringify(result)}`);
  return result.content.sha;
}

export async function onRequestPost(context) {
  const { env } = context;
  const ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
  const GH_TOKEN = env.GH_TOKEN || GH_TOKEN_FALLBACK;

  if (!ANTHROPIC_API_KEY) {
    return new Response(
      JSON.stringify({ error: 'ANTHROPIC_API_KEY が設定されていません。Cloudflare Pages の環境変数に追加してください。' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  try {
    const [episodesFile, metaFile, htmlFile] = await Promise.all([
      ghGet('episodes.json', GH_TOKEN),
      ghGet('meta.json', GH_TOKEN),
      ghGet('index.html', GH_TOKEN),
    ]);

    const episodes = JSON.parse(episodesFile.text);
    const meta = JSON.parse(metaFile.text);

    const lastManual = new Date(meta.lastManualUpdate || 0);
    const minutesSince = (Date.now() - lastManual.getTime()) / 60000;
    if (minutesSince < 10) {
      return new Response(
        JSON.stringify({ status: 'throttled', message: `前回の更新から${Math.ceil(10 - minutesSince)}分お待ちください` }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const today = new Date().toISOString().slice(0, 10);
    const series = ['A', 'B', 'C', 'D', 'E'];
    const randomSeries = series[Math.floor(Math.random() * series.length)];
    const seriesCount = episodes.filter(e => e.series === randomSeries).length;

    const prompt = `あなたは「気持ちいいを科学するNBWチャンネル」の動画企画アシスタントです。

## チャンネルコンセプト
- チャンネル名: 気持ちいいを科学するNBWチャンネル
- 講師: 吉田雅人（元テニスプレイヤー、身体個性学創案者）、豊田玲子（元ビーチバレー選手、ボディフィットネス日本代表）
- 専門: 身体個性学・体の使い方最適化・体癖・体壁（野口整体・体癖論から発展した独自理論）
- コアメッセージ: 「鍛えるより緩める。矯正するより、その人らしく動く。体は正しく使えば気持ちいいと感じるようにできている。」
- 10タイプ診断: 体の使い方の個性を10タイプに分類

## シリーズ構成
- シリーズA: 看板（体タイプ診断×部位別解放）
- シリーズB: アスリートパフォーマンス
- シリーズC: 一般向け日常不調
- シリーズD: 理論系譜（身体個性学の世界）
- シリーズE: 対談・検証バズ

## 指示
シリーズ${randomSeries}の新しい動画企画を1本考えてください。
既存${seriesCount}本と重複しない、視聴者に刺さる企画を生成してください。

## 出力形式（JSONのみ）
{
  "id": "${randomSeries}-${seriesCount + 1}",
  "series": "${randomSeries}",
  "number": ${seriesCount + 1},
  "title": "動画タイトル（逆説・数字・体験談などバズ要素入り）",
  "concept": "核心の切り口（100字以内）",
  "host": "吉田 or 豊田 or 吉田+豊田",
  "status": "planned",
  "isPriority": false,
  "tags": ["タグ1", "タグ2", "タグ3"]
}`;

    const anthropicRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!anthropicRes.ok) throw new Error(`Anthropic API error: ${anthropicRes.status}`);
    const anthropicData = await anthropicRes.json();
    const generatedText = anthropicData.content[0].text;

    const jsonMatch = generatedText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('AIからJSONが返ってきませんでした');
    const newEpisode = JSON.parse(jsonMatch[0]);

    const newEpisodes = [...episodes, newEpisode];
    const newMeta = {
      ...meta,
      lastUpdated: today,
      lastManualUpdate: new Date().toISOString(),
      totalEpisodes: newEpisodes.length,
    };

    let newHtml = htmlFile.text;
    newHtml = newHtml.replace(
      /const EMBEDDED_EPISODES = \[[\s\S]*?\];/,
      `const EMBEDDED_EPISODES = ${JSON.stringify(newEpisodes)};`
    );

    const commitMsg = `auto: 新エピソード追加 ${today}`;
    await Promise.all([
      ghPut('episodes.json', newEpisodes, episodesFile.sha, commitMsg, GH_TOKEN),
      ghPut('meta.json', newMeta, metaFile.sha, commitMsg, GH_TOKEN),
      ghPut('index.html', newHtml, htmlFile.sha, commitMsg, GH_TOKEN),
    ]);

    return new Response(
      JSON.stringify({ status: 'ok', episode: newEpisode, totalEpisodes: newEpisodes.length }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: String(err.message || err) }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}
