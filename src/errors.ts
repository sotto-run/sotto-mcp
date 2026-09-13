export const messages = {
  token_missing:
    "SOTTO_TOKEN を AI クライアントの MCP 設定に登録し、MCP プロセスを再起動してください。",
  token_invalid:
    "SOTTO_TOKEN の形式が不正です。Sotto の設定からトークンをコピーし直してください。",
  discovery_missing: "Sotto を起動し、設定で外部連携を有効にしてください。",
  discovery_invalid:
    "接続情報が破損しているか、安全に読み取れません。Sotto の外部連携を OFF/ON にしてください。",
  unsupported_api_version:
    "対応していないローカル API バージョンです。Sotto と sotto-mcp の対応バージョンを確認してください。",
  connection_failed:
    "Sotto に接続できません。アプリの起動と外部連携の状態を確認してください。",
  timeout:
    "Sotto の応答がタイムアウトしました。アプリの状態を確認してください。",
  cancelled: "操作がキャンセルされました。",
  unauthorized:
    "認証に失敗しました。SOTTO_TOKEN を Sotto の現在のトークンに更新し、MCP プロセスを再起動してください。",
  invalid_request:
    "入力を確認してください。文字列長、必須項目、重複 source、ページング条件を公開 API 仕様に合わせてください。",
  pro_feature_required:
    "この機能は現在利用できません。sotto_get_status と Sotto の設定で利用可能な機能を確認してください。",
  dictionary_limit_exceeded:
    "ユーザー辞書の上限を超えます。sotto_get_status で件数と上限を確認し、追加件数を減らしてください。",
  revision_conflict:
    "辞書が変更されています。最新の辞書を取得し、差分を再確認してから新しい revision で更新してください。",
  dictation_busy:
    "音声入力または確定処理が進行中です。完了後に操作してください。",
  request_too_large:
    "入力容量が上限を超えています。入力文字列または更新件数を減らしてください。",
  storage_error: "辞書を保存できませんでした。Sotto の状態を確認してください。",
  invalid_response:
    "Sotto から不正な応答を受信しました。アプリと MCP の対応バージョンを確認してください。",
  response_too_large:
    "Sotto の応答容量が上限を超えています。一覧の取得件数または入力を減らしてください。",
  redirect_rejected:
    "Sotto が HTTP リダイレクトを返したため接続を中止しました。外部連携の状態を確認してください。",
  api_error:
    "Sotto の API がエラーを返しました。アプリの状態を確認してください。",
  internal_error:
    "操作を完了できませんでした。MCP プロセスを再起動してください。",
} as const;

export type ErrorCode = keyof typeof messages;

export class SottoError extends Error {
  readonly code: ErrorCode;
  readonly outcomeUnknown: boolean;

  constructor(code: ErrorCode, outcomeUnknown = false) {
    super(messages[code]);
    this.name = "SottoError";
    this.code = code;
    this.outcomeUnknown = outcomeUnknown;
  }
}

export function errorResult(error: unknown) {
  const safe =
    error instanceof SottoError ? error : new SottoError("internal_error");
  const result = {
    error: {
      code: safe.code,
      message:
        safe.message +
        (safe.outcomeUnknown
          ? " 更新が保存されたか不明です。自動再送せず、接続復旧後に辞書を取得して反映を確認してください。"
          : ""),
      ...(safe.outcomeUnknown ? { outcomeUnknown: true } : {}),
    },
  };
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    structuredContent: result,
  };
}

export const httpErrorStatuses = {
  unauthorized: 401,
  invalid_request: 400,
  pro_feature_required: 403,
  dictionary_limit_exceeded: 409,
  revision_conflict: 409,
  dictation_busy: 409,
  request_too_large: 413,
  storage_error: 500,
} as const;
