# SlideFix

モニター・プロジェクターに表示されたスライドを、撮影画像から切り出して補正するWebアプリです。画像の読み込み・補正・保存は端末内で行います。初回アクセス時にアプリの静的ファイルと、同じ配信元にあるOpenCV.jsを読み込みます。

## 起動

Node.js 22.12以降または24 LTSを使用してください。

```sh
npm install
npm run dev
```

表示されたローカルURLを開きます。

```sh
npm run build
npm run preview
```

`dist/` が静的配信用の成果物です。ビルド時にOpenCV.jsとライセンスを含めます。Web Workerを読み込むため、HTTPまたはHTTPSで配信してください。

## 使い方

1. 撮影画像をドロップするか、「画像を追加」で複数枚を選択します。スマートフォンでは「カメラ」から直接撮影できます。
2. 自動補正後は前後を比較できます。「範囲を確認」と出た場合は四隅を動かし、「補正を適用」を選びます。角にフォーカスして矢印キーでも調整できます。
3. 左のハンドルをドラッグするか、上下ボタンで並べ替えます。チェックした画像のみを再検出する場合は「選択を再補正」を使用します。
4. 形式・画質・ファイル名を選び、個別画像・ZIP・PDFを保存します。PDFは一覧順で1枚につき1ページです。画像の向きに合わせたA4ページへ余白付きで配置します。

## 処理の詳細

- EXIF方向をブラウザの画像デコード時に適用します。対応する入力形式はブラウザのデコーダーに従います。
- OpenCV.jsでCanny、Otsu二値化、輪郭近似、確率的Hough変換を併用します。候補は各辺のエッジ量、内外の明度、面積、縦横比、画像外周への接触で評価します。枠と背景が似る場合や、境界が写っていない場合は手動指定を使用してください。
- 正規化座標を射影変換に使用し、検出用画像と書き出し画像の解像度を分けています。自動比率は四辺の長さから推定し、近い一般的なスライド比率に寄せます。
- OpenCVの中央値フィルター、トーン調整、アンシャープマスクで仕上げます。回転で生じる余白は白色です。
- ワーカー1本のキューで順次処理し、キャンセル時に作業中のワーカーを終了できます。書き出し時に原画像から再描画し、出力サイズを長辺4,096 pxかつ約1,200万画素以下に制限します。入力は1枚100 MBまでです。
- バイト単位で一致する複製を除きます。最新版のChrome・Edge・Safariを対象にしています。HEICは対応するブラウザでのみ利用できます。
- ZIPの圧縮レベルはコンテナ全体に適用します。JPEG・WebP・PDFには画質設定が適用されます。PNGは可逆形式です。

## テスト

```sh
npm test
npx playwright install chromium webkit
npm run test:e2e
```

座標・出力サイズ・ファイル名のユニットテストと、実際のWorkerを使うブラウザテストを同梱しています。ブラウザテストは合成撮影画像でスライド本体の検出、画像ごとの失敗の隔離、重複、手動補正、ZIP・PDF書き出しを確認します。実機Safariを確認する場合は端末のSafariで配信URLを開きます。

## GitHub Pages

ソースをリポジトリの `main` ブランチへ配置し、Settings → Pages → Build and deployment の Source を GitHub Actions に設定します。同梱のワークフローが `dist/` を公開します。相対パスでビルドするため、リポジトリ名を含む公開URLでも動作する構成です。

## 参照資料

- [OpenCV.jsチュートリアル](https://docs.opencv.org/4.x/d5/d10/tutorial_js_root.html)
- [TechStark OpenCV.js](https://github.com/TechStark/opencv-js)
- [MDN createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/WorkerGlobalScope/createImageBitmap)
- [MDN OffscreenCanvas.convertToBlob](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/convertToBlob)
- [Vite 静的デプロイ](https://vite.dev/guide/static-deploy)
- [JSZip](https://stuk.github.io/jszip/) · [jsPDF](https://github.com/parallax/jsPDF)

