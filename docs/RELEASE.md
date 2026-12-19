# Releases / リリース

## Version 1.7.7 / ChatGPTのメモリ使用量とスクロール位置の改善

The outline releases detached ChatGPT responses from its update queue and uses less memory when replacing many headings. It reuses an existing entry when a single response in the same identifiable turn reappears with a new message ID. Separate responses remain accessible.

ChatGPTで画面から取り除かれた回答を更新待ちの一覧から外し、大量の見出しを置き換える際のメモリ使用量を削減しました。同じターンと識別でき、回答が1件だけの場合は、再描画でメッセージIDが変わっても既存の目次項目を再利用します。複数の回答は個別に保持します。

Manual scrolling now stops an ongoing outline navigation animation. When earlier history loads just after you scroll, the extension helps keep the response you were reading in place if the browser and ChatGPT have not already adjusted the scroll position.

本文を手動でスクロールすると、目次からの移動アニメーションが止まります。スクロール直後に過去の履歴が読み込まれた場合は、ブラウザーやChatGPTがスクロール位置を調整していないときに、読んでいた回答の位置ずれを補正します。

The Chrome Web Store ZIP is 62,431 bytes. Release verification passed 94 unit tests and 76 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.7-chrome-web-store.zip.sha256).

Chromeウェブストア提出用ZIPは62,431バイトです。単体テスト94件、ブラウザーテスト76件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.7-chrome-web-store.zip.sha256)で確認できます。

## Version 1.7.6 / ChatGPT入力欄の幅を長文入力中も維持

The ChatGPT composer keeps its width when you paste and scroll a long draft or type while the outline is temporarily shown on hover. The width still adjusts when a pinned panel or a narrower window reduces the available space.

ChatGPTで長文を貼り付けてスクロールしたり、目次をホバーで一時表示したまま入力したりしても、入力欄の幅を維持します。パネルの固定やウィンドウ縮小で利用可能な領域が狭まれば、入力欄の幅を調整します。

The formal Chrome Web Store ZIP is 60,895 bytes. Release verification passed 94 unit tests and 68 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.6-chrome-web-store.zip.sha256).

正式なChromeウェブストア用ZIPは60,895バイトです。単体テスト94件、ブラウザーテスト68件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.6-chrome-web-store.zip.sha256)で確認できます。

## Version 1.7.5 / ChatGPT添付時の入力欄の幅修正

The ChatGPT composer keeps its width when you attach a file or hover over its controls. It still adjusts when a side panel or a narrower window reduces the available space.

ChatGPTでファイルを添付したり、ホバーで添付の操作ボタンを表示したりしても、入力欄の幅を維持します。サイドパネルやウィンドウ縮小で利用可能な領域が狭まれば、入力欄の幅を調整します。

The formal Chrome Web Store ZIP is 60,449 bytes. Release verification passed 94 unit tests and 66 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.5-chrome-web-store.zip.sha256).

正式なChromeウェブストア用ZIPは60,449バイトです。単体テスト94件とブラウザーテスト66件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.5-chrome-web-store.zip.sha256)で確認できます。

## Version 1.7.4 / ChatGPT入力欄の幅調整

ChatGPT composers keep their width when tooltips, menus, or modal dialogs open. They still adjust when a side panel or a narrower window reduces the available space, including while a dialog is open.

ChatGPTでは、ツールチップ、メニュー、モーダルダイアログを開いても背面の入力欄の幅を維持します。ダイアログの表示中も、サイドパネルやウィンドウ縮小で利用可能な領域が狭まれば、入力欄の幅を調整します。

The formal Chrome Web Store ZIP is 60,404 bytes. Release verification passed 94 unit tests and 65 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.4-chrome-web-store.zip.sha256).

正式なChromeウェブストア用ZIPは60,404バイトです。単体テスト94件とブラウザーテスト65件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.4-chrome-web-store.zip.sha256)で確認できます。

## Version 1.7.3 / 文章ブロックの青字保持とプロジェクトの幅修正

ChatGPT writing blocks keep the highlight on AI-edited text until the next edit. Closing and reopening the editor for the same revision preserves the highlight. Project menus and the Project settings dialog keep the background input and chat list at their existing widths.

ChatGPTの文章ブロックでは、AIが修正した箇所の青字を次の編集まで保持します。同じ版のエディターを閉じて開き直しても青字は残ります。プロジェクトのメニューや「プロジェクト設定」を開いても背面の入力欄とチャット一覧の幅を保ちます。

The formal Chrome Web Store ZIP is 59,892 bytes. Release verification passed 94 unit tests and 63 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.3-chrome-web-store.zip.sha256).

正式なChromeウェブストア用ZIPは59,892バイトです。単体テスト94件とブラウザーテスト63件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.3-chrome-web-store.zip.sha256)で確認できます。

## Version 1.7.2 / ブラウザー処理の負荷改善

This patch stops repeated page scans while idle, avoids full conversation scans during ordinary typing, and reuses measured positions while scrolling. Cached ChatGPT history keeps its outline labels, navigation and collapsed state while releasing references to detached page elements.

待機中にページ走査が繰り返される問題を修正し、通常の文字入力で会話全体を調べ直す処理を減らしました。スクロール時は計測済みの位置を再利用します。画面外に取り除かれたChatGPTの履歴は、目次の項目、移動先、折りたたみ状態を保持し、取り除かれたページ要素への参照を解放します。

Use the formal ZIP and its SHA-256 checksum from [GitHub v1.7.2](https://github.com/ten9miq/prompt-outline-navigator/releases/tag/v1.7.2) for the [existing Chrome Web Store listing](https://chromewebstore.google.com/detail/prompt-outline-navigator/nleamodjnjbpcemdbcemfpbaelkkmmpe). Check the developer dashboard for submission and review status.

[GitHub v1.7.2](https://github.com/ten9miq/prompt-outline-navigator/releases/tag/v1.7.2)の正式ZIPとSHA-256チェックサムを[既存のChromeウェブストア掲載](https://chromewebstore.google.com/detail/prompt-outline-navigator/nleamodjnjbpcemdbcemfpbaelkkmmpe)の更新に使用します。提出・審査状況は開発者ダッシュボードで確認できます。

The formal ZIP is 57,279 bytes. Build verification passed 94 unit and 59 browser tests and matched all 14 packaged files against the sources. See the [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.2-chrome-web-store.zip.sha256).

正式ZIPは57,279バイトです。単体テスト94件とブラウザーテスト59件が成功し、ZIP内の14ファイルをソースと照合しました。[SHA-256チェックサム](../dist/prompt-outline-navigator-1.7.2-chrome-web-store.zip.sha256)で確認できます。

GitHub published v1.7.2 from merge commit `e8d4e8b` on 2026-12-05. The ZIP and checksum downloaded from GitHub matched the verified local files. The same ZIP was submitted to the Chrome Web Store with automatic publication after approval. At 17:33 JST the dashboard showed version 1.7.2 pending review and version 1.7.1 publicly available.

2026年12月5日に、マージコミット `e8d4e8b` のv1.7.2をGitHubで公開しました。GitHubからダウンロードしたZIPとチェックサムは検証済みのローカルファイルと一致しました。同じZIPをChromeウェブストアに提出し、承認後の自動公開を選択しました。同日17:33（JST）に、開発者ダッシュボードで1.7.2が審査待ち、公開済み版が1.7.1であることを確認しました。

## Version 1.7.1 / ChatGPT入力欄の重なり修正

This patch limits composer widening when a ChatGPT side panel occupies part of the pane and restores the site's width when the editor or buttons would be obstructed. It covers the initial and conversation composers. Host access and extension permissions are unchanged.

ChatGPTのサイドパネルと入力欄が重なるときは拡幅を制限し、編集欄やボタンが覆われる場合はサイト標準の幅に戻します。初回入力欄と会話中の入力欄が対象です。対象サイトと拡張機能の権限は従来どおりです。

- Build and verify the formal ZIP with `npm run package:store`. The script runs the tests and checks each ZIP entry and its hash against the manifest-derived source files.
- 審査で動作を確認する場合は、サイドパネルを開閉したりウィンドウ幅を変えたりして、入力欄とボタンを操作できることを確認します。公開版はストアの商品ページで確認できます。

The [GitHub release](https://github.com/ten9miq/prompt-outline-navigator/releases/tag/v1.7.1) was published on 2026-12-03 from merge commit `692c1a0` with the formal ZIP and its [SHA-256 checksum](../dist/prompt-outline-navigator-1.7.1-chrome-web-store.zip.sha256). The same ZIP was submitted to the [existing Chrome Web Store listing](https://chromewebstore.google.com/detail/prompt-outline-navigator/nleamodjnjbpcemdbcemfpbaelkkmmpe) on 2026-12-03 with automatic publication after approval. The developer dashboard confirmed the submission was pending review.

2026年12月3日に、マージコミット `692c1a0` をタグ付けしてZIPとチェックサムをGitHubで公開しました。同じZIPをChromeウェブストアへ提出し、承認後に自動公開する設定で審査待ちになったことを確認しました。

## Version 1.7.0 release record / Gemini対応のリリース記録

The section below records the 2026-10-24 submission. Version 1.7.0 was later confirmed publicly available on the Chrome Web Store before the 1.7.1 update.

Gemini対応を含む正式リリース用の版数は`1.7.0`です。機能コミットでは1.6.3を維持し、完成したbranchのローカルmain統合直前の版数準備で一度だけ1.7.0へ更新したものです。公開済み`v1.6.3`のChatGPT向け成果物は上書きしません。過去の版数・ハッシュ・公開経過は[1.6.3の過去記録](RELEASE_1.6.3.md)に保存しています。

## Release contents / 更新内容

- Add `https://gemini.google.com/*` to content-script matches; keep the existing ChatGPT sites and `storage` permission.
- Build prompt/response-heading outlines from rendered Gemini history, follow streaming/remounts and SPA changes, and preserve light/dark behavior.
- Widen regular Gemini responses, sent-prompt bubbles, new/existing inputs and response action rows. Keep 32px response-wrapper gutters, reduced to 16px at viewport widths of 700px or less, while respecting native inner block spacing.
- Correct query margins, absolute desktop new-chat inputs, mobile input component margins, and the independent response-footer/action caps and centering.
- Keep Canvas/notebook content outside outline generation and width targeting. Preserve their UI coexistence, temporarily hide the TOC under mobile fullscreen Canvas, and wrap narrow inline code Canvas headers.
- Preserve ChatGPT outline, writing-block and discovered-history recovery behavior.

対応範囲と公開前に理解すべき制約は[Gemini対応と検証](GEMINI_SUPPORT.md)を参照してください。英日README、プライバシーポリシー、掲載原稿は同じ対応サイトと処理方針を記載します。

## Known limits / 既知の制約

Gemini outlines cover rendered turns only. Detached Gemini history is not retained or recovered; DOM-removal virtualization was not reproduced in the 20-turn live check. Do not claim ChatGPT-equivalent history recovery or unlimited-conversation verification.

Canvasとノートブックの内容自体は目次対象外です。実確認はノートブック1件・スライド型Canvas1件・単一HTMLのコードCanvas1件であり、全種類・全アカウント機能の保証ではありません。別注入機能のショートカット競合は対象拡張の幅補正解除後も再現し、相手側の設定やファイルは変更していません。

## Formal release artifact / 正式リリース用成果物

| Item | Status |
| --- | --- |
| Source version | `1.7.0` |
| Submission ZIP | `dist/prompt-outline-navigator-1.7.0-chrome-web-store.zip` |
| Checksum | `dist/prompt-outline-navigator-1.7.0-chrome-web-store.zip.sha256` |
| Build / exact ZIP verification | `npm run build`: 94 unit tests and 53 browser tests passed; all 14 packaged files matched source hashes |
| ZIP bytes / SHA-256 | `52,702 bytes` / `D94EDB7310E433B7EDEADBEEACDC57F06148B9BB440CD1389B5B7196A1275FE9` |
| Publication status | [GitHub v1.7.0](https://github.com/ten9miq/prompt-outline-navigator/releases/tag/v1.7.0), published `2026-10-24T13:26:33Z`; Chrome Web Store 1.7.0 awaiting review, confirmed `2026-10-24 22:53 JST` |

Build the formal package from the finalized versioned source:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $env:USERPROFILE 'AppData\Local\ms-playwright'
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/build-store-package.ps1
```

The builder runs `npm run build`, verifies the exact manifest-derived ZIP file list and every file hash, and reports SHA-256. The package contains runtime scripts, CSS, manifest, declared icons and `LICENSE` only. Documentation, tests, dependencies, logs, generated conversations and private content are excluded. Use `-SkipTests` only immediately after successful checks of unchanged runtime.

`1.7.0` is the single version for this package, the local main merge, and any later authorized tag/GitHub release. The package is checked against the merged runtime without rebuilding it merely to change documentation or Git history.

### Previous local review / 以前の確認用ZIP

`dist/prompt-outline-navigator-1.6.3-chrome-web-store-review.zip` was a review-only build before the version increment: 52,701 bytes, SHA-256 `FBA9EBB745DAA5218E89E57ED22A0B062E49E1AB102D0BC61FDFDB916B29DDF6`. It must not be used as the Gemini store update. The historical submission ZIP `dist/prompt-outline-navigator-1.6.3-chrome-web-store.zip` and its checksum remain unchanged.

## Store listing and privacy / 掲載原稿とプライバシー

| Field | Prepared value / action |
| --- | --- |
| Existing store item | `nleamodjnjbpcemdbcemfpbaelkkmmpe`; use the existing item |
| Name | `Prompt Outline Navigator` |
| Short description | `A live table-of-contents and navigation sidebar for ChatGPT and Gemini conversations` |
| Detailed listing | [Japanese](../store-assets/listing.ja.txt), [English](../store-assets/listing.en.txt) |
| Homepage | `https://github.com/ten9miq/prompt-outline-navigator` |
| Support | `https://github.com/ten9miq/prompt-outline-navigator/issues` |
| Privacy source | [English](../PRIVACY.md), [Japanese](../PRIVACY.ja.md), dated `2026-10-24` |
| Public privacy URL | `https://github.com/ten9miq/prompt-outline-navigator/blob/main/PRIVACY.ja.md`; updated source published and existing store URL preserved |
| Store images | Existing fictional ChatGPT examples remain usable; see [asset notes](../store-assets/README.md) |

Single purpose: provide a local outline and in-page navigation for ChatGPT and Gemini conversations, plus supported ChatGPT documents and feeds.

| Disclosure | Preparation |
| --- | --- |
| `storage` | Store only sidebar mode and width in `chrome.storage.local` |
| Site access | Add `https://gemini.google.com/*`; preserve `https://chatgpt.com/*` and `https://chat.openai.com/*` |
| Data use | Local page processing only; retain communications/content disclosure, with no developer collection, transmission, sale or sharing |
| Remote code | No remote code, analytics or new permission categories |
| Distribution | Existing regions and distribution settings preserved; automatic publication after review approval retained |

追加ホストへのアクセスをストア申告へ反映しました。日英の単一用途・storage・対象3ホストの説明と審査用テスト手順を保存し、リモートコードなし・既存のデータ利用申告を維持しました。日本語・英語の商品説明は「すべての言語用」の共通説明欄へ併記しています（4,741文字）。Gemini対応の概要もパッケージから反映済みです。既存画像・カテゴリ・言語・配布設定は維持しました。

## Reviewer checks / レビュー確認項目

1. Load the unpacked checkout or extract the 1.7.0 submission ZIP, then reload ChatGPT and Gemini tabs. Confirm the added Gemini site access using the reviewer's own account.
2. In Gemini, check prompt pairing, headings, incremental updates and upper/middle/lower navigation. Compare the outline with rendered content, including attachment-only groups.
3. Check pinned/hover modes, resizing and reload persistence. Inspect response text, prompts, new-chat/existing inputs and response action rows at normal and narrow widths; inspect actual text/controls, not only document scrollWidth.
4. Check notebook/source-dialog and Canvas coexistence where available. Canvas/notebook content should not become a new outline source; narrow inline and fullscreen controls must remain reachable.
5. Recheck representative ChatGPT conversations, writing blocks and virtualized-history destinations. Gemini's detached-history limitation must remain explicit.
6. Use anonymous fixtures via `npm test` for deterministic transitions. Do not include account credentials, private conversation URLs, feedback submissions or private screenshots in review material.

## Local source and remaining publication steps / ローカル統合と残りの公開手順

The feature commit keeps version 1.6.3. A single version-preparation commit selects 1.7.0 immediately before the local main merge; commit identities are recorded in Git history. Local commits, versioning, main integration and formal package creation are authorized by this preparation request.

mainとannotated tag `v1.7.0`をpushし、GitHub releaseを公開しました。tagはリリースmerge `d1d32f124c20d0d415b2e8d7bbb543af07801348`を指します。正式ZIPとチェックサムの2件をGitHubからdownloadし、ローカルとのhash一致を確認しました。

1. GitHub publication is complete: tag `v1.7.0` identifies the verified release merge and the ZIP/checksum are attached. A subsequent documentation-only commit records this state; it does not move the release tag or change the package.
2. Chrome Web Store submission is complete: upload of the formal 1.7.0 ZIP and saved listing/privacy/reviewer updates preceded submission. The dashboard showed the success dialog and **審査待ち** at `2026-10-24 22:53 JST`; the package page confirmed draft 1.7.0 and published 1.6.3. The time is the observed confirmation time, not a separately reported server timestamp.
3. Await Google's review. Automatic publication after approval was selected in the submission dialog. This is not approval or confirmation that 1.7.0 is publicly available on the store. Check the [existing store item](https://chromewebstore.google.com/detail/prompt-outline-navigator/nleamodjnjbpcemdbcemfpbaelkkmmpe) and dashboard for the eventual outcome.
4. Record approval/publication separately when confirmed; preserve the release tag and package during documentation-only updates.

## Previous release record / 過去版の記録

[Version 1.6.3](RELEASE_1.6.3.md) records the published ChatGPT history-navigation patch, its original ZIP/hash and earlier releases. Its historical pending-review entry remains unchanged; the current dashboard confirmed 1.6.3 as published before the 1.7.0 submission.
