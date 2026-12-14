# eiwa（アプリの中の部品）

英和辞書を引く計算。画面なし。もとは、ちょっと辞書（shiodome47/chottojisho）の `src/lookup.js` です（TypeScript にして、語彙の欄に載せる短い意味を作る計算を足しました）。

- `buildIndex(texts)`: 辞書のテキスト（「見出し語 タブ 意味」）から、引くための表を作る。先に渡したものが先に出る
- `lookup(index, text)`: 選んだ文字を引く（1〜4 語。熟語 → 1 語ずつ。変化した形も）
- `meaningOf(index, term)`: 語彙の欄の語・チャンクの、紙に載せる短い意味（熟語は全体が辞書にあるときだけ。`~` のあるものは引かない）
- `shortMeaning(meaning)`: 長い意味を、はじめの 2 つまでにする

辞書のファイルは `public/dict/ejdict.txt`（くじらはんど の [EJDict](https://github.com/kujirahand/EJDict)。パブリックドメイン）と `public/dict/extra.txt`（自分で足す意味）。読みこむのは `src/dict.ts`（要るときに 1 回だけ）。

ちょっと辞書と、このアプリの 2 つで使っているので、npm の部品（例: `@shiodome47/eiwa`）にする候補です（辞書のファイルも一緒に配る形）。
