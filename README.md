# FICTIONIA 保全事例検索 MCP

公開用に作った架空の保全事例3件を読み取り専用で検索するサーバーです。
ツール名は `search_maintenance_cases` です。Node.js 24で動作し、外部パッケージやAPIキーは不要です。
検索語には短い設備分類や現象を使います。サーバーコードは検索語を記録しません。

## Renderで試す

ZIPを展開し、中の4ファイルをGitHubリポジトリのルートに置きます。
Renderで新しいWeb Serviceを作り、そのリポジトリを選択します。

| 項目 | 設定 |
|---|---|
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/healthz` |
| Instance Type | Free（接続検証用） |

MCPはRenderが発行したHTTPSアドレスの `/mcp` で待ち受けます。
ログイン不要で、申請時の認証方式は `none` を想定しています。

Developer Portalが確認文字列を発行したら、Renderの環境変数
`OPENAI_APPS_CHALLENGE` に指定された文字列を設定します。
`/.well-known/openai-apps-challenge` はその文字列をプレーンテキストで返します。
設定前の同URLは404を返します。
