# Sotto Local API v1

この文書は `sotto-mcp` が実装する HTTP 契約です。Sotto のローカル API / MCP 設計に基づき、未確定だった JSON フィールド・ページング・上限値を具体化しています。**アプリ側の API は未実装であり、実アプリとの互換性確認前です。** この仕様を満たす実装または公開モックで開発・テストできます。

## 接続・認証

Sotto は外部連携 ON 時に IPv4 `127.0.0.1:0` で待ち受け、開始後に次のファイルを原子的に書き出します。

```text
~/Library/Application Support/run.sotto.app/local-api.json
```

```json
{ "apiVersion": 1, "port": 54321 }
```

接続情報は UTF-8 JSON、最大4096 bytes、所有ユーザーの通常ファイル、権限 `0600` とします。MCP はシンボリックリンク、余分なフィールド、範囲外のポート、非対応メジャーバージョンを拒否します。`port` は1〜65535の整数です。トークン・URL・ホストは含めません。毎回読み直し、接続失敗時も削除やポート探索を行いません。

全要求に `Authorization: Bearer <SOTTO_TOKEN>` と `Accept: application/json` を付与します。POST は `Content-Type: application/json` と実際の UTF-8 byte 数の `Content-Length` を付与します。接続先は `http://127.0.0.1:<port>` 固定で、リダイレクト・プロキシ・自動再送を使用しません。

アプリ側は全 API のトークンを検証し、接続先に一致する `Host` のみを受け入れ、`Origin` 付き要求を拒否します。CORS は提供しません。認証・ライセンス・保存・競合制御の正は Sotto 側です。MCP annotations はクライアントへのヒントです。

## 共通形式と制限

成功時は HTTP `200`、UTF-8 `application/json` です。本文圧縮は使用しません。下記のフィールドを必須とし、null と省略を区別します。MCP は成功応答を検証し、スキーマ外のフィールドをツール結果から除去します。入力の未知フィールドは拒否します。

| 項目                 | 上限                                  |
| -------------------- | ------------------------------------- |
| 接続情報             | 4096 bytes                            |
| HTTP 応答ヘッダー    | 16 KiB                                |
| HTTP 要求 JSON 本文  | 256 KiB（UTF-8）                      |
| HTTP 応答本文        | 1 MiB（宣言値と実読込量の両方を検証） |
| HTTP 通信時間        | 1要求10秒、接続から本文受信完了まで   |
| 一覧取得件数         | 1〜100、既定50                        |
| 一括更新件数         | 1〜100                                |
| source / replacement | 各1〜256 UTF-16 code units            |
| 検索 query           | 0〜256 UTF-16 code units              |
| preview 入力 text    | 1〜16384 UTF-16 code units            |
| revision             | 1〜256 UTF-16 code units              |
| cursor               | 1〜2048 UTF-16 code units             |
| bundleId             | 1〜255文字                            |

HTTP 待受側にもヘッダー・本文の容量、受信時間、同時処理数の制限が必要です。アプリ側の同時処理数や Free/Pro の外部連携利用可否は、この MCP 実装で独立に決定しません。本文容量はエスケープ後の実 byte 数で検証するため、文字数上限内でも `request_too_large` になり得ます。

## GET /v1/status

MCP: `sotto_get_status`、入力 `{}`。

```json
{
  "apiVersion": 1,
  "appVersion": "0.1.0",
  "capabilities": {
    "listUserDictionary": true,
    "upsertUserDictionary": true,
    "previewCorrection": true
  },
  "dictionary": { "count": 2, "limit": 20 }
}
```

capabilities は現在の利用可否です。count は保存済み項目の総数、limit は現在のプランに適用される上限（無制限は `null`）です。count が limit を超える既存状態も有効です。ライセンスキー、発話テキスト、前面アプリ情報は返しません。

## GET /v1/user-dictionary

MCP: `sotto_list_user_dictionary`。

| query parameter / MCP 引数 | 意味                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `query`（任意）            | source または replacement の部分一致検索。大文字小文字を区別し、未指定・空文字は全件対象 |
| `limit`（任意）            | 1ページの件数。MCP は未指定時も `50` を送信                                              |
| `cursor`（任意）           | 前の応答の nextCursor をそのまま送信                                                     |

例: `GET /v1/user-dictionary?limit=50&query=Sotto`。各値は URL エンコードします。辞書の保存順を維持します。

```json
{
  "entries": [{ "source": "そっと", "replacement": "Sotto" }],
  "revision": "session-id:42",
  "nextCursor": null
}
```

最終ページでは nextCursor は `null` です。それ以外は不透明な文字列を返します。続きは同じ query / limit で取得します。アプリ側では cursor を revision と検索条件に対応付け、辞書変更で無効になった場合は `revision_conflict`、不正な cursor や条件変更は `invalid_request` とします。競合時は cursor を破棄して先頭から取得し直します。MCP は cursor を解釈せず、全件の自動取得も行いません。

revision は UI からの変更も含め、辞書内容が変わるたびに更新する不透明な文字列です。アプリ再起動前の値が誤って一致してはいけません。

## POST /v1/user-dictionary/upsert

MCP: `sotto_upsert_user_dictionary`。HTTP 本文と MCP 引数は同じです。

```json
{
  "expectedRevision": "session-id:42",
  "entries": [{ "source": "そっと", "replacement": "Sotto" }]
}
```

```json
{
  "entries": [{ "source": "そっと", "replacement": "Sotto" }],
  "revision": "session-id:43"
}
```

応答 entries は要求の対象項目を要求順に返します。MCP は source / replacement の前後の空白・改行を除去します（Foundation `whitespacesAndNewlines` に合わせた Unicode White_Space と U+200B）。文字数上限は受信した文字列に適用し、trim 後の空文字や重複 source も拒否します。文字種変換や大小文字変換は行いません。

アプリ側も同じ入力を検証し、source 一致の項目をその位置で更新、新規項目は要求順で末尾に追加します。最新辞書への全変更を検証して1回で保存し、部分成功は返しません。revision 不一致は保存せず `revision_conflict`、録音・確定処理中は `dictation_busy` とします。UI と API の変更を共通ガードで保護してください。

Free/Pro の制限、既に上限超過の場合に件数を増やさない編集を許可する判定、保存失敗時の元状態保持は Sotto 側の責務です。MCP は独立した辞書ストアや課金判定を持ちません。

## POST /v1/correction/preview

MCP: `sotto_preview_correction`。HTTP 本文と MCP 引数は同じです。

```json
{ "text": "そっとを使う", "bundleId": "com.example.Editor" }
```

```json
{ "text": "Sottoを使う", "revision": "session-id:43" }
```

bundleId は任意で、英数字・ハイフンの非空セグメントをドットで区切ります。指定時はそのアプリのプロファイル・辞書パック・ライセンスを解決し、未指定時はデフォルト設定を使用します。前面アプリを自動取得しません。入力 text の空白・改行はそのまま渡します。補正後の text は空文字でも有効です。

アプリ側は保存済み辞書と設定のスナップショットから独立した L1 パイプラインを作り、既存のフィラー除去・辞書置換・音声コマンド変換・正規化を適用します。辞書の保存、録音、認識コンテキスト変更、履歴・補正ログ保存、HUD 更新、挿入は行いません。音声認識自体の精度測定ではありません。

## エラー

HTTP の共通形式:

```json
{
  "error": {
    "code": "revision_conflict",
    "message": "辞書が変更されています。"
  }
}
```

| HTTP | code                      | 対応                                         |
| ---- | ------------------------- | -------------------------------------------- |
| 401  | unauthorized              | トークン更新と MCP 再起動                    |
| 400  | invalid_request           | 必須項目・重複・文字数・ページング条件の確認 |
| 403  | pro_feature_required      | status とアプリ設定で利用可能機能を確認      |
| 409  | dictionary_limit_exceeded | status の件数・上限を確認し追加を減らす      |
| 409  | revision_conflict         | 最新辞書を再取得して差分を確認               |
| 409  | dictation_busy            | 音声入力・確定処理の完了を待つ               |
| 413  | request_too_large         | 入力を減らす                                 |
| 500  | storage_error             | 成功扱いせずアプリの状態を確認               |

MCP は HTTP status と code の組み合わせで判定し、上流の message や内部例外を返さず、固定の案内へ変換します。未知のエラーと status/code 不一致は `api_error` です。

MCP 固有のコードは `token_missing`、`token_invalid`、`discovery_missing`、`discovery_invalid`、`unsupported_api_version`、`connection_failed`、`timeout`、`cancelled`、`invalid_response`、`response_too_large`、`redirect_rejected`、`api_error`、`internal_error` です。入出力・容量の検証でも上記のコードを使用します。

ツールの実行エラーは `isError: true` とし、`content` の JSON テキストと `structuredContent` に `{ "error": { "code", "message" } }` を返します。SDK が入力スキーマ違反を検出した場合も `isError: true` ですが、SDK 標準のテキスト形式です。成功時は検証済みの JSON を両方に返します。outputSchema は成功応答を記述します。

更新要求送信後の接続断・タイムアウト・キャンセルや、不正な成功応答では `error.outcomeUnknown: true` を追加します。自動再送せず、復旧後に辞書を取得して反映を確認してください。要求送信前の検証失敗では追加しません。

## 契約テスト

[公開 JSON 例](../test/fixtures/local-api-v1.json) は架空の辞書です。両リポジトリの入出力テストに使用できます。

[モック](../test/helpers/mock-sotto.ts) は loopback HTTP・Bearer 認証・4 API を提供し、[stdio 結合テスト](../test/server.test.ts) から実際の MCP プロセスを検証します。モックの簡易 cursor と辞書置換はテスト用で、アプリ側の revision 付き cursor・永続化・課金判定・L1 処理を代替しません。
