# sotto-mcp

Sotto のユーザー辞書と L1 補正プレビューを、同じ Mac 上の AI クライアントから利用する stdio MCP サーバーです。

**実装状況:** MCP 側の実装とモックによる結合テストを用意しています。参照元の Sotto にはローカル API がまだ実装されていないため、実アプリ接続には [公開 API 契約](docs/local-api-v1.md) に対応する Sotto が必要です。設計書で未確定だった応答形式・ページング・制限値は、この契約で具体化しています。アプリ側との契約確認は未完了です。

## ツール

| 名前                           | 操作                                                                 |
| ------------------------------ | -------------------------------------------------------------------- |
| `sotto_get_status`             | アプリ/API バージョン、利用可能機能、辞書件数・上限を取得            |
| `sotto_list_user_dictionary`   | 検索とページングで辞書を取得（既定50件、最大100件）                  |
| `sotto_upsert_user_dictionary` | 取得済み revision を使って最大100項目を一括追加・更新                |
| `sotto_preview_correction`     | 保存済み辞書で入力文字列を L1 補正し、使用した revision とともに返す |

削除・全件置換、録音、発話履歴、音声データ、L2、OCR、クリップボード操作、他アプリへの挿入は提供しません。プレビューは音声認識の精度測定ではありません。

## ローカルからの起動

Node.js 24.5 以降と npm を使います。

```sh
npm ci
npm run build
```

対応する Sotto で外部連携を有効にし、設定からトークンをコピーします。AI クライアントの MCP 設定に、ビルドした `dist/index.js` の絶対パスと `SOTTO_TOKEN` を登録してください。

```json
{
  "mcpServers": {
    "sotto": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/sotto-mcp/dist/index.js"],
      "env": {
        "SOTTO_TOKEN": "<Sotto の設定からコピーしたトークン>"
      }
    }
  }
}
```

クライアントによって設定形式は異なります。`node` の場所は `command -v node` で確認できます。stdout を MCP 専用にするため、クライアントからは `npm start` ではなく `node dist/index.js` を直接起動します。トークンを含む設定ファイルは Git へ追加しないでください。

接続先は毎回 `~/Library/Application Support/run.sotto.app/local-api.json` から取得します。ホスト・ポートの設定は不要です。Sotto を再起動しても次のツール実行で新しいポートを使用します。Sotto 未起動・トークン未設定でも MCP の起動とツール一覧取得は成功します。

MCP SDK の stdio クライアントを使い、2025 形式と `2026-07-28` 形式の接続を検証しています。個別の AI クライアント UI と署名済み Sotto アプリでの接続は未検証です。

## 辞書更新の手順

1. `sotto_list_user_dictionary` で現在の項目と `revision` を取得します。
2. 差分を確認し、`expectedRevision` と `entries: [{ source, replacement }]` を `sotto_upsert_user_dictionary` へ渡します。
3. `sotto_preview_correction` へ文字列を渡し、保存後の補正結果を確認します。アプリ別設定を使う場合は `bundleId` を指定します。

`revision_conflict` では最新辞書を取得して差分を再確認します。更新のタイムアウト・接続断では保存済みの可能性があるため、自動再送せず、接続復旧後に辞書を取得して反映を確認してください。

トークン再発行後は MCP 設定を更新してプロセスを再起動します。`discovery_missing` は Sotto の起動と外部連携 ON を、`discovery_invalid` は外部連携 OFF/ON を確認してください。エラーコードの一覧は [公開 API 仕様](docs/local-api-v1.md#エラー) を参照してください。

## 開発と検証

```sh
npm run check     # format、型チェック、ビルド、単体・結合テスト
npm run format
npm pack --dry-run
```

テストは公開 JSON 例と `127.0.0.1` のモック HTTP API を使います。SDK クライアントがビルド済み MCP を子プロセスとして起動し、実際の stdio と HTTP 経路を検証します。private リポジトリ、実トークン、Sotto アプリは不要です。一時接続情報は `.test-tmp/` に作成し、実際の Sotto 設定を変更しません。

モックは Sotto の代役であり、Keychain・ライセンス判定・辞書の永続保存・UI との競合制御・実 L1 パイプラインの正しさは検証しません。これらと実アプリ接続は Sotto 側の実装後に検証が必要です。

Sotto の開発用 fixture がある場合は、実際の Swift HTTP サーバーと辞書保存・L1 パイプラインを使う追加の結合テストを実行できます。Sotto 側で `zsh scripts/local-api.test.sh` を実行してから、その生成物を指定します。

```sh
SOTTO_TEST_FIXTURE=/absolute/path/to/sotto/.build/local-api-app-test/local-api-app-test npm run test:sotto
```

このテストは `npm test` と public CI には含めません。マイク、個人の Keychain、通常のアプリ起動は fixture に差し替えています。

公式 SDK は `@modelcontextprotocol/server` / `client` 2.0.0 に固定しています。実装は [公式 SDK v2 ドキュメント](https://ts.sdk.modelcontextprotocol.io/v2/) とインストール済みの型定義に基づきます。

## 配布

`bin` とビルド済み JavaScript を npm パッケージに含める構成です。npm への公開は行っていません。公開パッケージ名とライセンスが未決定のため、現時点では `private: true` / `UNLICENSED` としています。公開前に名称・ライセンスを決定して `LICENSE` を追加し、実アプリとの接続およびパッケージのインストールを検証してください。

## プライバシー / Privacy

Sotto と MCP 間の通信は、Bearer 認証付きの `127.0.0.1` HTTP に限定します。リダイレクトや外部プロキシを使用せず、辞書の内部保存ファイルを直接読み書きしません。トークン・辞書内容・入力文字列をアプリケーションログに記録しません。エラーでは内部例外や HTTP API の任意のメッセージをそのまま返しません。

ツールで取得した辞書とプレビュー結果は AI クライアントへ渡ります。そのクライアントがクラウドモデルへ送信する場合があるため、利用先のデータ設定を確認してください。Sotto のオンデバイス処理と連携先での情報の扱いは別です。

Communication between Sotto and this MCP server uses authenticated HTTP on `127.0.0.1`. It does not follow redirects, use external proxies, or directly access dictionary storage. Application logs do not include tokens, dictionary contents, or preview input.

Dictionary entries and correction previews requested through tools are returned to your AI client. That client may send them to a cloud model according to its settings and policies. Sotto's on-device processing does not determine how the connected AI client handles this data.
