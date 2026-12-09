export interface CategoryFaq {
  question: string;
  answer: string;
}

export interface CategoryTopic {
  title: string;
  description: string;
}

/**
 * カテゴリートップ下部の説明セクションの文章。
 * 本番の問題文を読んで、その問題集で実際に出題している内容を書く。一般論（そのツールを学ぶ理由など）は書かない。
 * 問題数は問題を足すたびに変わるので、文章には書かない。
 * faqs は画面と構造化データ（FAQPage）の両方に使われる。
 */
export interface CategorySeoContent {
  overview: string;
  topics: CategoryTopic[];
  faqs: CategoryFaq[];
  relatedCategories: { slug: string; name: string }[];
}

const categoryContentMap: Record<string, CategorySeoContent> = {
  "react-basic": {
    overview:
      "useState・useEffect・useRefなどのHookの挙動を中心に、コードを読んで結果を当てる問題が多い問題集です。「setCount(count + 1)を1つのハンドラで2回呼ぶといくつ増えるか」「依存配列を省略したuseMemoはどうなるか」のように、書いたとおりに動かない場面を確かめます。React.memoやContextによる余分な再レンダー、ハイドレーション不一致、StrictModeでEffectが2回走る理由も出題します。",
    topics: [
      {
        title: "useStateとuseEffect",
        description:
          "stateの更新がまとめて処理されるタイミング、オブジェクトのstateの更新方法、依存配列に入れ忘れたときに古い値を参照する問題、クリーンアップ関数が実行されるタイミングを扱います。",
      },
      {
        title: "useRef・useMemo・useCallback",
        description:
          "再レンダーしても値が残るuseRefの使いどころ、setIntervalのIDの保存先、依存配列を空にしたuseCallbackが古いstateを参照するケースを出題します。",
      },
      {
        title: "再レンダーと最適化",
        description:
          "React.memoしても子が再レンダーされる原因、Context Providerのvalueに毎回新しいオブジェクトを渡したときの影響、リストのkeyに配列のインデックスを使う問題点を問います。",
      },
      {
        title: "JSXとエラー",
        description:
          "{items.length && ...} が0を表示する理由、オブジェクトをそのまま表示したときのエラー、「Rendered more hooks than during the previous render」の原因、eslint-plugin-react-hooksが報告するコードを扱います。",
      },
    ],
    faqs: [
      {
        question: "クラスコンポーネントの問題はありますか？",
        answer:
          "ほとんどありません。関数コンポーネントとHookを前提にした問題が中心で、クラスに関する出題はライフサイクルメソッドとHookの対応やError Boundaryなど一部に限られます。",
      },
      {
        question: "Next.jsの問題も含まれますか？",
        answer:
          "Server Componentsやハイドレーションのように、React自体の仕組みとして説明できる範囲は含みます。App Routerのルーティングやキャッシュなど、Next.js固有の機能は「Next.js」の問題集で出題しています。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "ts-general", name: "TypeScript" },
      { slug: "html-basic", name: "HTML基礎" },
    ],
  },

  "html-basic": {
    overview:
      "要素と属性の役割を1つずつ確かめる問題集です。nav・article・asideの使い分け、label要素のfor属性、type属性を省略したbuttonをform内でクリックしたときの動作、imgのsrcsetとalt、metaのviewportやOGPなど、書き方を知っていても理由を説明しにくい部分を問います。target=\"_blank\"のセキュリティ対策やtabindex、aria-labelなど、アクセシビリティに関する問題も含みます。",
    topics: [
      {
        title: "セマンティック要素",
        description:
          "nav・article・aside・mainなどの役割の違い、見出し要素の正しい使い方、ブロック要素とインライン要素の違いを扱います。",
      },
      {
        title: "フォーム",
        description:
          "action・method属性、required、label要素のfor属性、fieldsetとlegendによるグループ化、ラジオボタンを1つだけ選べるようにするname属性、datalistを出題します。",
      },
      {
        title: "画像・メタ情報",
        description:
          "srcsetによるレスポンシブ画像、loading属性による遅延読み込み、viewport・charset・OGP・ファビコンの指定方法を問います。",
      },
      {
        title: "アクセシビリティと安全性",
        description:
          "alt属性の目的、role・aria-label・tabindexの使い方、iframeのsandbox属性、target=\"_blank\"を使うときに付ける指定を扱います。",
      },
    ],
    faqs: [
      {
        question: "CSSやJavaScriptの問題も含まれますか？",
        answer:
          "含みません。外部CSSの読み込み方やscript要素のdefer属性のように、HTML側の書き方として出てくる部分だけを出題します。スタイルの指定は「CSS」、DOM操作は「JavaScript」の問題集にあります。",
      },
      {
        question: "HTML5より前の書き方は出ますか？",
        answer:
          "出ません。HTML5以降の書き方を前提にしています。文字コードの指定のように、古い書き方と比べて推奨される書き方を選ぶ問題はあります。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "react-basic", name: "React基礎" },
      { slug: "security-general", name: "セキュリティ" },
    ],
  },

  "css-basic": {
    overview:
      "レイアウトとセレクタを中心にした問題集です。Flexboxで子要素を中央に置く指定、gridのauto-fillで列数を自動で変える方法、position: stickyが効く条件、z-indexを指定しても前面に出ない原因など、実装中によく引っかかる場面を問います。:has()・:is()と:where()の違い、コンテナクエリ、clamp()、ネイティブのネスティングのように、比較的新しい機能も扱います。",
    topics: [
      {
        title: "FlexboxとGrid",
        description:
          "主軸方向の配置、flex-grow、gap、grid-template-columnsとgrid-template-areas、auto-fillによる列数の自動調整を扱います。",
      },
      {
        title: "セレクタと詳細度",
        description:
          "詳細度の比較、子セレクタ・属性セレクタ・nth-child、:hoverや::beforeなどの疑似クラスと疑似要素、:has()と:is()・:where()の違いを出題します。",
      },
      {
        title: "ボックスモデルと配置",
        description:
          "box-sizing: border-box、positionの各値、z-indexが効かない原因、display: noneとvisibility: hiddenの違い、overflowとtext-overflowの組み合わせを問います。",
      },
      {
        title: "レスポンシブとアニメーション",
        description:
          "メディアクエリ、rem・emの基準、clamp()、aspect-ratio、コンテナクエリ、transitionとキーフレームアニメーションを扱います。",
      },
    ],
    faqs: [
      {
        question: "TailwindなどのCSSフレームワークの問題はありますか？",
        answer:
          "ありません。素のCSSだけを出題します。sr-onlyのようにフレームワークでよく見るクラスは、何のために使うかを問う形で出題しています。",
      },
      {
        question: "ブラウザごとの対応状況は問われますか？",
        answer:
          "問いません。:has()やコンテナクエリなどの新しい機能も、書き方と動作だけを出題しています。",
      },
    ],
    relatedCategories: [
      { slug: "html-basic", name: "HTML基礎" },
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "react-basic", name: "React基礎" },
    ],
  },

  "javascript-basic": {
    overview:
      "構文の基本から非同期処理、テストまでを扱う問題集です。「同期のconsole.logとPromiseのコールバックが出力される順番」「0 == \"\" の評価結果」「アロー関数のthis」のように、実行結果を予想する問題を多く含みます。fetch・URL・localStorageなどのWeb API、ES Modulesのexport、webpackとVite、VitestとJestのモックもあり、ブラウザとNode.jsの両方で使う知識を確かめられます。",
    topics: [
      {
        title: "型・演算子・スコープ",
        description:
          "=== と == の違い、falsyな値、??と?.、短絡評価、let・constのスコープ、巻き上げ、クロージャを扱います。",
      },
      {
        title: "非同期処理",
        description:
          "Promiseの3つの状態、async/awaitの実行順序、同期処理とPromiseのコールバックの実行順、Promise.allで1つが失敗したときの結果を出題します。",
      },
      {
        title: "配列・オブジェクト・Web API",
        description:
          "map・filter・reduce・Array.from、分割代入とスプレッド構文、Map・Set、JSON.stringify、URLとsearchParams、fetchの戻り値、cookieとlocalStorageの違いを問います。",
      },
      {
        title: "モジュールと開発ツール",
        description:
          "ES Modulesのexportとexport default、webpackとViteの役割、ESLintのno-unused-vars、Vitestのvi.mockが効かない原因やモック関数が指定の引数で呼ばれたかの検証を扱います。",
      },
    ],
    faqs: [
      {
        question: "TypeScriptの問題も含まれますか？",
        answer:
          "テストのサンプルコードなどにTypeScriptが出てくることはありますが、型の書き方を問う問題は「TypeScript」の問題集にまとめています。",
      },
      {
        question: "フレームワークの知識は必要ですか？",
        answer:
          "必要ありません。ReactやVueを使わずに書ける範囲で出題しています。DOM操作も、querySelectorやaddEventListenerなど標準のAPIだけを使います。",
      },
    ],
    relatedCategories: [
      { slug: "ts-general", name: "TypeScript" },
      { slug: "react-basic", name: "React基礎" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
    ],
  },

  "vue-basic": {
    overview:
      "Vue 3のテンプレート構文とComposition APIを中心にした問題集です。v-ifとv-showの違い、v-modelによる双方向バインディング、refとcomputed、watchとwatchEffect、nextTickでDOMの更新を待つ場面などを問います。UIライブラリのVuetifyについて、v-appが必要な理由、12分割のグリッド、ma-4のような余白クラスを問う問題も含みます。",
    topics: [
      {
        title: "テンプレートとディレクティブ",
        description:
          "テキスト補間、v-bind・v-model・v-if・v-show・v-for、v-forのkey、イベント修飾子を扱います。v-bindの書き方を誤ったときのエラーメッセージも出題します。",
      },
      {
        title: "Composition APIとリアクティビティ",
        description:
          "setup、ref、computedとmethodsの違い、watchとwatchEffectの違い、データ変更後にnextTickでDOMの更新を待つ理由を問います。",
      },
      {
        title: "コンポーネント",
        description:
          "propsとスロット、Teleport、フラグメント、scoped CSS、ライフサイクルフック（Vue 2からの名前の変更を含む）、dataを関数で定義する理由を扱います。",
      },
      {
        title: "Vuetify",
        description:
          "v-app、v-rowとv-colのグリッド、余白のユーティリティクラス、v-slotの役割を出題します。",
      },
    ],
    faqs: [
      {
        question: "Vue 2の問題は含まれますか？",
        answer:
          "Vue 3が前提です。ただし、destroyedがunmountedに変わったことやdataを関数にする理由のように、Vue 2から引き継いだ書き方や変更点を問う問題はあります。",
      },
      {
        question: "Nuxtの問題はありますか？",
        answer:
          "ありません。Vue本体とVue Router、状態管理のPinia、UIライブラリのVuetifyまでを扱っています。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "ts-general", name: "TypeScript" },
      { slug: "html-basic", name: "HTML基礎" },
    ],
  },

  "nodejs-basic": {
    overview:
      "Node.jsのランタイムとしての仕組みと、サーバーを動かすときに出るエラーを扱う問題集です。イベントループとノンブロッキングI/O、fs・path・Buffer・Stream・EventEmitterなどのコアモジュール、process.envやworker_threadsを問います。EADDRINUSE、ERR_HTTP_HEADERS_SENT、未処理のPromise拒否といったエラーの原因、nvm・fnm・Corepackによるバージョン管理、FastifyやAsyncLocalStorageなど実務で使う周辺の知識も含みます。",
    topics: [
      {
        title: "ランタイムの仕組み",
        description:
          "V8、シングルスレッドとイベントループ、process.nextTick、同期版と非同期版のfsメソッド、worker_threadsとclusterを扱います。",
      },
      {
        title: "コアモジュール",
        description:
          "path.join、process.env、Buffer、Streamのpipe、EventEmitter、util.promisify、child_process、httpモジュールでのサーバー作成を出題します。",
      },
      {
        title: "よく出るエラー",
        description:
          "ポートが使用中のEADDRINUSE、レスポンス送信後にヘッダーを設定したERR_HTTP_HEADERS_SENT、catchしていないPromiseの拒否、uncaughtExceptionイベントを扱います。",
      },
      {
        title: "バージョン管理とパッケージ",
        description:
          "セマンティックバージョニング、nvm・fnm・Volta、.nvmrc、Corepackを使ったYarnの有効化、npm auditをCIで動かす目的を問います。",
      },
    ],
    faqs: [
      {
        question: "Expressの使い方を問う問題はありますか？",
        answer:
          "少しだけあります。中心はNode.js本体の仕組みで、Expressはエラーの原因を問う問題で出てくる程度です。FastifyやロガーのpinoなどWebサーバー周りのライブラリも数問あります。",
      },
      {
        question: "ブラウザのJavaScriptとの違いは問われますか？",
        answer:
          "問われます。windowに当たるglobal、__dirname、CommonJSのmodule.exportsなど、Node.jsだけにある仕組みを出題しています。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "ts-general", name: "TypeScript" },
      { slug: "aws-basic", name: "AWS基礎" },
    ],
  },

  "aws-basic": {
    overview:
      "AWSの主なサービスが何をするものかを1問ずつ確かめる問題と、APIのエラーコードから原因を選ぶ問題でできた問題集です。EC2・S3・RDS・Lambda・VPC・IAMを中心に、AccessDeniedException、ExpiredTokenException、NoSuchBucketなどのエラーの意味を問います。「EC2上のアプリにアクセスキーを置かずにS3を使わせる」「中断してよいバッチ処理を安く動かす」のような、SAA試験に近い形式のシナリオ問題も含みます。",
    topics: [
      {
        title: "コンピューティングとネットワーク",
        description:
          "EC2・Lambda・ECS・Fargate・EKS、ELBとAuto Scaling、VPCのサブネットがパブリックになる条件、セキュリティグループ、Lambdaの実行時間の上限を扱います。",
      },
      {
        title: "ストレージとデータベース",
        description:
          "S3のストレージクラスとLifecycle、バケットポリシーで許可してもアクセスできない原因、EBSのボリュームタイプ、EFS、RDSのマルチAZ配置、DynamoDBのパーティションキー、ElastiCacheを出題します。",
      },
      {
        title: "エラーコード",
        description:
          "AccessDeniedException・InvalidClientTokenId・ThrottlingException・ServiceQuotaExceededException、S3のNoSuchBucket・NoSuchKey・BucketAlreadyExists、EC2のInsufficientInstanceCapacityなど、エラーが示す原因と対処を問います。",
      },
      {
        title: "セキュリティと運用",
        description:
          "IAMロール、責任共有モデル、KMS・Secrets Manager、WAFとShield、CloudWatch・CloudTrail、Cost ExplorerとBudgets、CloudFormationを扱います。",
      },
    ],
    faqs: [
      {
        question: "SAA（ソリューションアーキテクト アソシエイト）試験の対策に使えますか？",
        answer:
          "サービスの役割を覚える段階では使えます。試験と同じように複数のサービスを組み合わせて選ぶシナリオ問題もありますが、数は多くありません。分野の「SAA模擬試験 — セキュアな設計」などで絞ると、その形式の問題を中心に解けます。",
      },
      {
        question: "エラーコードの問題は何に役立ちますか？",
        answer:
          "AWS CLIやSDKを使っていて例外が返ってきたときに、権限・認証情報・リソース名・クォータのどれを疑えばよいかを判断する練習になります。",
      },
    ],
    relatedCategories: [
      { slug: "nodejs-basic", name: "Node.js基礎" },
      { slug: "nginx-basic", name: "Nginx基礎" },
      { slug: "security-general", name: "セキュリティ" },
    ],
  },

  "git-basic": {
    overview:
      "日常的に使うGitコマンドと、作業中に出るエラーメッセージを扱う問題集です。「detached HEAD」「non-fast-forward」「refusing to merge unrelated histories」「index.lock: File exists」などのメッセージが何を意味するかを問います。reset・revert・restore・switchの使い分け、rebaseとpull --rebase、cherry-pick、reflog、merge --squashのほか、GitHub ActionsやGit Flowの問題も含みます。",
    topics: [
      {
        title: "エラーメッセージ",
        description:
          "detached HEAD、pushの拒否（non-fast-forward）、コンフリクト、未コミットの変更があってブランチを切り替えられない、SSH鍵のPermission denied、index.lockが残っている場合などを扱います。",
      },
      {
        title: "取り消しと履歴の書き換え",
        description:
          "reset（--soft・--hard）とrevertの違い、restoreとswitch、commit --amend、reflogで失ったコミットを探す方法、push --forceを出題します。",
      },
      {
        title: "ブランチとrebase",
        description:
          "branch・switch -c・merge --no-ff、rebaseの中止、pull --rebaseを使う場面、rebase後のpushが拒否される理由、cherry-pick、merge --squash直後の状態を問います。",
      },
      {
        title: "GitHubとワークフロー",
        description:
          "GitHub Actionsのジョブの実行順、ワークフローファイルの置き場所、Git Flowのmainとdevelopの役割、監査ログを扱います。",
      },
    ],
    faqs: [
      {
        question: "GUIツールの操作は問われますか？",
        answer:
          "問われません。コマンドラインのgitコマンドと、その出力やエラーメッセージを前提にしています。",
      },
      {
        question: "git switchやgit restoreも扱いますか？",
        answer:
          "扱います。Git 2.23で追加されたswitchとrestoreを、従来のcheckoutやresetと比べて使い分ける問題があります。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
      { slug: "security-general", name: "セキュリティ" },
    ],
  },

  "nginx-basic": {
    overview:
      "Nginxの設定ファイルの書き方と運用中に出るエラーを扱う問題集です。nginx -tによる構文チェック、設定の再読み込み、proxy_passによるリバースプロキシ、upstreamによる負荷分散、locationの優先順位、rootとaliasの違いを問います。502 Bad Gateway、413 Request Entity Too Large、upstream sent too big headerといったエラーの原因も出題します。",
    topics: [
      {
        title: "設定ファイルの基本",
        description:
          "ディレクティブの末尾のセミコロン、server_name、listenとHTTPS（ssl）の指定、worker_processes auto、access_logの指定を扱います。",
      },
      {
        title: "リバースプロキシと負荷分散",
        description:
          "proxy_pass、upstreamブロック、keepaliveを出題します。",
      },
      {
        title: "locationと静的ファイル",
        description:
          "locationの修飾子の優先順位、rootとaliasの違い、try_files、expiresによるブラウザキャッシュ、gzip圧縮、returnによるリダイレクトを問います。",
      },
      {
        title: "エラーと運用",
        description:
          "nginx -tでの構文チェック、停止せずに設定を反映する方法、502・413のエラー、プロキシ先のヘッダーが大きすぎるときのエラーログを扱います。",
      },
    ],
    faqs: [
      {
        question: "Apacheとの比較は出題されますか？",
        answer:
          "比較そのものは出題しません。大量の同時接続を少ないリソースで処理できるイベント駆動の仕組みのように、Nginxの特徴として問う問題はあります。",
      },
      {
        question: "Docker上でのNginxの設定も扱いますか？",
        answer:
          "扱いません。Nginx自体の設定と運用に絞っています。コンテナの設定は「Docker」の問題集にあります。",
      },
    ],
    relatedCategories: [
      { slug: "aws-basic", name: "AWS基礎" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
      { slug: "security-general", name: "セキュリティ" },
    ],
  },

  "security-general": {
    overview:
      "Web開発で必要になるセキュリティの基本を扱う問題集です。CORSエラーやMixed Content、ERR_SSL_PROTOCOL_ERRORなどブラウザに表示されるエラーの意味、SQLインジェクション・XSS・CSRFの手口と対策、パスワードの保存方法を問います。401と403の違い、Basic認証での送信方法、JWTの注意点、OAuth 2.0が解決する課題、ゼロトラストや最小特権の原則も出題します。",
    topics: [
      {
        title: "ブラウザに出るエラー",
        description:
          "CORSポリシーによるブロック、Mixed Content、ERR_SSL_PROTOCOL_ERROR、403と502のエラーが出たときに考えられる原因を扱います。",
      },
      {
        title: "Webアプリへの攻撃と対策",
        description:
          "SQLインジェクション、XSS、CSRF、ディレクトリトラバーサル、中間者攻撃、WAFの役割を出題します。",
      },
      {
        title: "認証と認可",
        description:
          "パスワードのハッシュ化、多要素認証、401と403の違い、Basic認証、JWTの扱い方、OAuth 2.0の目的を問います。",
      },
      {
        title: "考え方と攻撃の種類",
        description:
          "最小特権の原則、ゼロトラスト、ソーシャルエンジニアリング、DDoS攻撃、ランサムウェアを扱います。",
      },
    ],
    faqs: [
      {
        question: "情報処理安全確保支援士などの資格対策になりますか？",
        answer:
          "資格試験向けには作っていません。Web開発の実装やエラー調査で出てくる範囲に絞っているので、セキュリティマネジメントの分野は扱いません。",
      },
      {
        question: "HTTPSにすれば安全なのですか？",
        answer:
          "HTTPSで防げるのは、通信の盗聴・改ざんと、接続先のなりすましです。XSSやSQLインジェクションのようなアプリケーションの脆弱性は防げません。HTTPSにすると何を防げるのかを問う問題があります。",
      },
    ],
    relatedCategories: [
      { slug: "nodejs-basic", name: "Node.js基礎" },
      { slug: "html-basic", name: "HTML基礎" },
      { slug: "nginx-basic", name: "Nginx基礎" },
    ],
  },

  "sql-basic": {
    overview:
      "SQLの基本構文とテーブル設計を扱う問題集です。SELECT・WHERE・ORDER BY・LIMIT、GROUP BYとHAVING、LEFT JOINで残る行、NULLの判定、サブクエリとUNIONを問います。主キー・外部キー・一意制約、正規化、多対多の関係の表し方、インデックスとEXPLAIN、トランザクションとACID、プレースホルダーでSQLインジェクションを防ぐ理由も出題します。",
    topics: [
      {
        title: "データの取得",
        description:
          "SELECT・WHERE・ORDER BY・LIMIT・DISTINCT、LIKEによる部分一致、IS NULL、サブクエリ、UNIONを扱います。",
      },
      {
        title: "結合と集計",
        description:
          "LEFT JOINで結合したときに残る行数、COUNT、GROUP BYとHAVINGの違いを出題します。",
      },
      {
        title: "テーブル設計",
        description:
          "主キー・外部キー・UNIQUE制約、正規化、1対多と多対多の関係、カラムの追加、DELETEとTRUNCATEの違いを問います。",
      },
      {
        title: "トランザクションとインデックス",
        description:
          "COMMITとROLLBACK、ACIDの原子性、途中でサーバーが止まったときの扱い、インデックスの目的と主キーとの関係、EXPLAIN、プレースホルダーを扱います。",
      },
    ],
    faqs: [
      {
        question: "どのデータベースを前提にしていますか？",
        answer:
          "MySQLやPostgreSQLなど、主要な製品で共通して使える構文を中心に出題しています。",
      },
      {
        question: "ORMを使っていても役に立ちますか？",
        answer:
          "役に立ちます。ORMが組み立てるSQLを読むときや、遅いクエリをEXPLAINで調べるときに、ここで扱う構文とインデックスの知識を使います。ORMを使うべきかどうかを問う問題もあります。",
      },
    ],
    relatedCategories: [
      { slug: "nodejs-basic", name: "Node.js基礎" },
      { slug: "security-general", name: "セキュリティ" },
      { slug: "docker", name: "Docker" },
    ],
  },

  "cs-basic": {
    overview:
      "データ構造・OS・ネットワーク・暗号など、コンピュータサイエンスの基礎を広く浅く扱う問題集です。スタックとキュー、ハッシュの衝突、二分探索とクイックソートの計算量、プロセスとスレッド、仮想メモリ、TCPとUDP、DNS、公開鍵暗号とデジタル署名を問います。Segmentation fault・StackOverflowError・Deadlock・Connection refusedのように、実行時に出るエラーから原因を考える問題も含みます。",
    topics: [
      {
        title: "データ構造とアルゴリズム",
        description:
          "スタック（LIFO）とキュー（FIFO）、リンクリストと配列の違い、ハッシュの衝突、二分探索とクイックソートの最悪計算量を扱います。",
      },
      {
        title: "OSとメモリ",
        description:
          "プロセスとスレッドの違い、仮想メモリの目的、記憶装置の速度の階層、Segmentation fault・StackOverflowError・Out of Memory・Deadlockの原因を出題します。",
      },
      {
        title: "ネットワークと暗号",
        description:
          "TCPとUDP、IPアドレスとMACアドレス、DNS、HTTPステータスコード、PUTとPATCH、リバースプロキシ、公開鍵暗号とデジタル署名を問います。",
      },
      {
        title: "設計とテスト",
        description:
          "テスト駆動開発の進め方、依存性注入の目的、ミドルウェア、関数型プログラミングでいう関数、UUIDを扱います。",
      },
    ],
    faqs: [
      {
        question: "基本情報技術者試験の対策になりますか？",
        answer:
          "試験の出題範囲に合わせた問題集ではありません。Web開発をしていて出会う範囲に絞っているので、試験対策としては一部の分野だけになります。",
      },
      {
        question: "数学の知識は必要ですか？",
        answer:
          "必要ありません。計算量もO(log n)やO(n²)といった表記の意味がわかれば解ける問題にしています。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "security-general", name: "セキュリティ" },
      { slug: "ts-general", name: "TypeScript" },
    ],
  },

  "ts-general": {
    overview:
      "TypeScriptの型の書き方と、コンパイル時に出るエラーを扱う問題集です。TS2322・TS2345・TS2339・TS2531・TS2769などのエラーが何を指摘しているかを問います。ユニオン型・ジェネリクス・Partial/Pick/Record・keyof・typeof・never、asによる型アサーションが実行時には何もしないこと、ZodのparseとsafeParseの違いやスキーマからの型の導出、TypeORMの使い方も含みます。",
    topics: [
      {
        title: "コンパイルエラー",
        description:
          "TS2322（代入できない型）、TS2345（引数の型の不一致）、TS2339（存在しないプロパティ）、TS2531（nullの可能性）、TS2769（一致するオーバーロードがない）、process.envやモジュールが見つからないエラーを扱います。",
      },
      {
        title: "型の書き方",
        description:
          "型推論、interfaceとtypeの違い、ユニオン型、ジェネリクス、タプル、readonly、never、anyとunknownの違いを出題します。",
      },
      {
        title: "型の操作",
        description:
          "Partial・Pick・Record、keyofとtypeof、asによる型アサーションとas unknown asの危険性、@ts-expect-errorの挙動を問います。",
      },
      {
        title: "ライブラリと実行環境",
        description:
          "Zodのparse・safeParse・z.inferとz.lazy、TypeORMのマイグレーション、tsconfig.jsonのstrict、tscを経由せずに実行する方法を扱います。",
      },
    ],
    faqs: [
      {
        question: "JavaScriptを知らなくても解けますか？",
        answer:
          "JavaScriptの文法がわかっている前提で作っています。型が付いていない部分の動作は「JavaScript」の問題集で先に確かめておくと解きやすくなります。",
      },
      {
        question: "エラー番号を覚える必要はありますか？",
        answer:
          "ありません。問題文にはエラーメッセージの文面も載せているので、番号ではなくメッセージの意味から原因を選べます。",
      },
    ],
    relatedCategories: [
      { slug: "javascript-basic", name: "JavaScript基礎" },
      { slug: "react-basic", name: "React基礎" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
    ],
  },

  "docker": {
    overview:
      "DockerfileとDocker Composeを書いて動かすときの問題を扱う問題集です。COPYやRUNのキャッシュが効かない理由、マルチステージビルド、ENTRYPOINTとCMDの違い、EXPOSEを書いてもアクセスできない理由、depends_onを指定してもDB接続に失敗する理由などを問います。「Cannot connect to the Docker daemon」「exited with code 137」「no space left on device」などのエラーや、Windowsで使うWSL 2の設定とエラーも含みます。",
    topics: [
      {
        title: "Dockerfileとビルド",
        description:
          "レイヤーのキャッシュ、COPYの順番でnpm installを毎回やり直さない書き方、マルチステージビルド、.dockerignore、WORKDIR、rootユーザーで動かさない設定、ベースイメージの選び方を扱います。",
      },
      {
        title: "Docker Compose",
        description:
          "depends_onと起動順、サービス名による接続、環境変数の渡し方、profilesで補助サービスを必要なときだけ起動する方法、bind mountでnode_modulesが消える問題を出題します。",
      },
      {
        title: "コンテナの操作とネットワーク",
        description:
          "ポートの公開、docker exec・logs・inspect、ユーザー定義ネットワーク、ボリュームによるデータの保持、イメージのpushを問います。",
      },
      {
        title: "エラーとWSL 2",
        description:
          "デーモンに接続できない、ポートの重複、終了コード137、ディスク容量不足、ボリュームへの書き込み権限、WSL 2の.wslconfigとインストール時のエラーを扱います。",
      },
    ],
    faqs: [
      {
        question: "Kubernetesの問題はありますか？",
        answer:
          "ありません。1台のマシンでDockerとDocker Composeを使う範囲に絞っています。",
      },
      {
        question: "docker-composeとdocker composeのどちらを前提にしていますか？",
        answer:
          "現在のdocker compose（Compose V2）を前提にしています。2つのコマンドの違いを問う問題もあります。",
      },
    ],
    relatedCategories: [
      { slug: "nginx-basic", name: "Nginx基礎" },
      { slug: "aws-basic", name: "AWS基礎" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
    ],
  },

  "linux": {
    overview:
      "Webサーバーの操作でよく使うLinuxコマンドを扱う問題集です。chmod 755で設定されるパーミッション、grepとfind、psとkill、tar.gzの展開、dfとduの違い、crontabの書き方、シンボリックリンク、リダイレクトとパイプの違いを問います。相対パスでディレクトリやファイルを作る場面や、存在しないディレクトリにtouchしたときの動作のように、コマンドを打ったときの結果を予想する問題も含みます。",
    topics: [
      {
        title: "ファイルと権限",
        description:
          "chmodの数値表記、シンボリックリンクの作成、touchとディレクトリの関係、相対パスでのファイルやディレクトリの作成を扱います。",
      },
      {
        title: "検索とテキスト処理",
        description:
          "grepによる文字列の検索、findによるファイルの検索、ログからERRORを含む行だけを取り出す方法を出題します。",
      },
      {
        title: "プロセスとシステム",
        description:
          "psとkill、dfとduの違い、crontabでの定期実行、sshでの接続、tarでの展開、>・>>・|の違いを問います。",
      },
    ],
    faqs: [
      {
        question: "サーバー構築の問題はありますか？",
        answer:
          "ありません。コマンドの使い方に絞っています。Webサーバーの設定は「Nginx」、コンテナは「Docker」の問題集にあります。",
      },
      {
        question: "Windowsでも練習できますか？",
        answer:
          "WSL 2を入れれば、問題に出てくるコマンドをWindows上のLinux環境で試せます。WSLの設定とエラーは「Docker」の問題集で出題しています。",
      },
    ],
    relatedCategories: [
      { slug: "docker", name: "Docker" },
      { slug: "nginx-basic", name: "Nginx基礎" },
      { slug: "aws-basic", name: "AWS基礎" },
    ],
  },

  "nextjs": {
    overview:
      "Next.jsのApp Routerを前提にした問題集です。Server ComponentsとClient Componentsの分け方、fetchのキャッシュと再検証、Server Actions、Route Handlers、generateMetadata、loading.tsxやnot-found.tsxなどの特別なファイルを、「管理画面のサイドバーをページ移動しても保持したい」のような実装の要件から選ぶ形で問います。ハイドレーションエラーやVercelへのデプロイ後に環境変数が読めないといった、よく出るエラーの原因も出題します。",
    topics: [
      {
        title: "Server ComponentsとClient Components",
        description:
          "use clientが必要な場面、Server ComponentからClient Componentへイベント処理の関数を渡したときのエラー、Client Componentをasync関数にしたときのエラー、Server Componentでのcookies()を扱います。",
      },
      {
        title: "ルーティングと特別なファイル",
        description:
          "動的ルートとgenerateStaticParams、ルートグループ、キャッチオールルート、layout.tsxとtemplate.tsx、loading.tsx・not-found.tsx、並列ルートを出題します。",
      },
      {
        title: "データ取得とキャッシュ",
        description:
          "fetchのキャッシュと再検証、リクエストごとに最新データを返す方法、特定のデータだけキャッシュを破棄する方法、Suspenseでの段階的な表示、同じfetchの重複排除を問います。",
      },
      {
        title: "Server Actions・Route Handlers・デプロイ",
        description:
          "フォームの送信とリダイレクト、JSONを返すRoute Handler、Middlewareでのリダイレクト、Vercelでの環境変数、クライアントで環境変数がundefinedになる理由を扱います。",
      },
    ],
    faqs: [
      {
        question: "Pages Routerの問題はありますか？",
        answer:
          "ほとんどありません。App Routerを前提にしていますが、静的生成にgetStaticPropsを使う問題など、Pages Routerの書き方が出てくる問題も一部あります。",
      },
      {
        question: "Reactの知識はどこまで必要ですか？",
        answer:
          "コンポーネント・props・useStateがわかっていれば解き始められます。ハイドレーションやSuspenseの問題は、「React」の問題集で先に仕組みを確かめておくと理解しやすくなります。",
      },
    ],
    relatedCategories: [
      { slug: "react-basic", name: "React基礎" },
      { slug: "ts-general", name: "TypeScript" },
      { slug: "nodejs-basic", name: "Node.js基礎" },
    ],
  },
};

export function getCategorySeoContent(
  slug: string
): CategorySeoContent | null {
  return categoryContentMap[slug] ?? null;
}
