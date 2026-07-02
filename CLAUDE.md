# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

NBWチャンネル企画管理ダッシュボード。「気持ちいいを科学するNBWチャンネル」（吉田雅人・豊田玲子）の動画企画をブラウザで管理する社内向け単一HTML SPA。Cloudflare Pages にデプロイ。

GitHub リポジトリ: `iwaicollective-bot/nbw-channel-dashboard`

## デプロイ

**git push では本番に反映されない**(Cloudflare Pagesとgitは未連携。2026-07-02に実測で確認)。デプロイは wrangler の直接アップロード方式:

```bash
export CLOUDFLARE_API_TOKEN=<トークン>   # 未設定なら ~/.zshrc 等で設定
python3 deploy.py
```

`deploy.py` が Node.js を /tmp に自動用意し、`wrangler pages deploy` で `functions/` 込みでアップロードする。git push はソース管理・バックアップ用として継続すること。

### 既知の課題

`functions/api/refresh.js`(＋企画を追加ボタン)は GitHub に episodes.json をコミットするが、**本番の静的ファイルは更新されない**(git未連携のため)。ボタンで追加した企画を本番に反映するには `git pull` → `python3 deploy.py` が必要。恒久対応の選択肢: Cloudflare Pages を git 連携に切り替える、またはフロントの loadData() を GitHub raw から取得する方式に変える。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `index.html` | CSS・JS・台本コンテンツを含む単一ファイルSPA（データは起動時にJSONをfetch） |
| `episodes.json` | エピソードデータ（**唯一のデータソース**） |
| `series.json` | シリーズデータ（**唯一のデータソース**） |
| `meta.json` | チャンネルメタデータ（最終更新日、総エピソード数など） |
| `functions/api/refresh.js` | Cloudflare Pages Function：Claude APIで新企画を生成しGitHubに書き戻す |
| `add_f_scripts.py` | シリーズF台本をindex.htmlに注入するユーティリティ（一度きりの使用が多い） |

## アーキテクチャの核心

### データの単一ソース化（2026-07-02 リファクタ済み）

エピソード・シリーズデータの正は `episodes.json` / `series.json` のみ。`index.html` は `init()` 時に `loadData()` で両JSONを fetch する（埋め込みデータは廃止）。手動編集はJSONファイルだけでよい。

`functions/api/refresh.js` は Claude API で新エピソードを生成し、`episodes.json` と `meta.json` の2ファイルだけをGitHub APIでコミットする（index.htmlの正規表現置換は廃止）。

注意: JSONをfetchするため、ローカル確認は `python3 -m http.server` 等で行う（`file://` 直開きでは動かない）。

### index.html の主要セクション（コメントで区切られている）

```
一次情報ソース      → SOURCES_BY_SERIES（シリーズ別参考文献）
Q&Aヘルパー        → qa() 関数
台本詳細コンテンツ  → SCRIPT_CONTENT（A-1, A-2, E-1の詳細台本）
                     SCRIPT_CONTENT_F（Fシリーズ台本）
STATE              → 状態変数の初期化
NAV / STATS / etc  → UI操作のロジック
AUTH               → パスワードロック（sessionStorageで管理）
INIT               → 初期化・レンダリング呼び出し
```

### 台本コンテンツの優先順位

`getGenericScript(ep)` 関数が台本を返す際：
1. `SCRIPT_CONTENT_F[ep.id]` に該当があればそれを使用
2. `SCRIPT_CONTENT[ep.id]` に該当があればそれを使用（関数内には明示的なチェックはなく `SCRIPT_CONTENT_F` のみチェック後は SCRIPT_CONTENT で暗黙的に処理される）
3. どちらにもなければ汎用台本を自動生成

台本は `hook / problem / theory / practice / summary` の5セクション構成。`qa()` ヘルパーで質問者・回答者を指定する。

### 環境変数（Cloudflare Pages に設定）

- `ANTHROPIC_API_KEY` — refresh エンドポイントで Claude Haiku を呼ぶために必須
- `GH_TOKEN` — GitHub API へのコミットに必要（`iwaicollective-bot/nbw-channel-dashboard` への write 権限）

## シリーズ構成

| ID | タイトル | 優先度 |
|---|---|---|
| A | 看板「体タイプ診断×部位別解放」 | 5 |
| B | アスリートパフォーマンス | 4 |
| C | 一般向け日常不調 | 4 |
| F | トレンド×身体個性学（新） | 4 |
| D | 理論系譜「身体個性学の世界」 | 3 |
| E | 対談・検証バズ | 3 |

エピソードIDは `{シリーズ}-{番号}` 形式（例: `A-1`, `F-10`）。

## add_f_scripts.py の使い方

シリーズFの詳細台本を `index.html` に追記する際に使用：

```bash
python3 add_f_scripts.py
```

`// ===== STATE =====` コメントの直前に `SCRIPT_CONTENT_F` オブジェクトを挿入し、`getGenericScript()` に参照コードを追加する。新シリーズの台本を追加する場合はこのスクリプトをパターンとして参照する。
