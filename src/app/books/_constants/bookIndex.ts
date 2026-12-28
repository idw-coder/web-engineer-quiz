export interface BookIndexItem {
  /** 目次に出す名前。読者が探す言葉（サービス名）を書く */
  label: string;
  chapter: string;
  /** 飛び先の見出しの文言。省略すると章の先頭を開く */
  heading?: string;
}

/**
 * 章名ではなくサービス名で引く目次（本のslug → グループ）。ここに無い本は章の一覧を出す。
 * 見出しの文言を変えたら `heading` も直す。食い違いと、目次から漏れた章は
 * scripts/tests/bookIndex.test.mjs で検出する。
 */
export const BOOK_INDEX: Record<string, readonly { label: string; items: readonly BookIndexItem[] }[]> = {
  'aws-saa-c03': [
    {
      label: 'はじめに',
      items: [
        { label: '試験範囲と申し込み', chapter: 'exam-and-design-overview' },
      ],
    },
    {
      label: 'IAM・アカウント',
      items: [
        { label: 'IAM', chapter: 'iam-and-least-privilege' },
        { label: 'IAMポリシー', chapter: 'iam-policy-types-and-evaluation' },
        { label: 'STS', chapter: 'iam-and-least-privilege', heading: 'AWS STSで一時認証情報を発行する' },
        { label: '外部ID', chapter: 'multi-account-and-federation', heading: '外部IDで第三者にロールを許可する' },
        { label: 'IAM Roles Anywhere', chapter: 'iam-and-least-privilege', heading: 'IAM Roles AnywhereでAWSの外のサーバーにロールを渡す' },
        { label: 'ABAC', chapter: 'iam-and-least-privilege', heading: 'ABACでタグの値をもとに許可する' },
        { label: 'IAM Access Analyzer', chapter: 'iam-and-least-privilege', heading: 'IAM Access Analyzerで外部アクセスと未使用の権限を見つける' },
        { label: 'Organizations', chapter: 'multi-account-and-federation', heading: 'AWS Organizationsで複数アカウントを管理する' },
        { label: 'SCP', chapter: 'multi-account-and-federation', heading: 'SCPで使える操作の上限を決める' },
        { label: 'Control Tower', chapter: 'multi-account-and-federation', heading: 'AWS Control Towerでマルチアカウント環境を構築する' },
        { label: 'IAM Identity Center', chapter: 'multi-account-and-federation', heading: 'IAM Identity Center' },
        { label: 'Directory Service', chapter: 'multi-account-and-federation', heading: 'AWS Directory Service' },
      ],
    },
    {
      label: 'ネットワーク',
      items: [
        { label: 'VPC', chapter: 'vpc-network-security', heading: 'Amazon VPC' },
        { label: 'Security Group', chapter: 'vpc-network-security', heading: 'Security Group' },
        { label: 'NACL', chapter: 'vpc-network-security', heading: 'Network ACL（NACL）' },
        { label: 'NAT Gateway', chapter: 'vpc-network-security', heading: 'NAT Gateway' },
        { label: 'VPC Endpoint', chapter: 'vpc-network-security', heading: 'VPC Endpoint' },
        { label: 'PrivateLink', chapter: 'vpc-network-security', heading: 'AWS PrivateLink' },
        { label: 'VPC Lattice', chapter: 'vpc-network-security', heading: 'Amazon VPC Lattice' },
        { label: 'VPCピアリング', chapter: 'vpc-network-security', heading: 'VPCピアリング' },
        { label: 'Transit Gateway', chapter: 'network-performance', heading: 'AWS Transit Gateway' },
        { label: 'Site-to-Site VPN', chapter: 'vpc-network-security', heading: 'AWS Site-to-Site VPN' },
        { label: 'カスタマーゲートウェイ', chapter: 'vpc-network-security', heading: 'カスタマーゲートウェイでオンプレミス側の機器を登録する' },
        { label: 'Client VPN', chapter: 'vpc-network-security', heading: 'AWS Client VPN' },
        { label: 'Direct Connect', chapter: 'vpc-network-security', heading: 'AWS Direct Connect' },
        { label: 'Route 53', chapter: 'route-53' },
        { label: 'Route 53 VPC Resolver', chapter: 'route-53', heading: 'Route 53 VPC Resolver' },
        { label: 'CloudFront', chapter: 'network-performance', heading: 'Amazon CloudFront' },
        { label: 'CloudFrontの地理的制限', chapter: 'network-performance', heading: 'CloudFrontの地理的制限' },
        { label: 'Global Accelerator', chapter: 'network-performance', heading: 'AWS Global Accelerator' },
      ],
    },
    {
      label: 'コンピューティング',
      items: [
        { label: 'コンピューティングの選び方', chapter: 'compute-selection' },
        { label: 'EC2', chapter: 'ec2' },
        { label: 'ENI・ENA・EFA', chapter: 'ec2', heading: 'ENI・ENA・EFA' },
        { label: 'Session Manager', chapter: 'ec2', heading: 'Systems Manager Session Managerで接続する' },
        { label: 'EC2 Instance Connectエンドポイント', chapter: 'ec2', heading: 'EC2 Instance ConnectエンドポイントでSSH・RDP接続する' },
        { label: 'ELB', chapter: 'scalability-and-ha', heading: 'Elastic Load Balancing（ELB）' },
        { label: 'Auto Scaling', chapter: 'scalability-and-ha', heading: 'Auto Scaling' },
        { label: 'Lambda', chapter: 'lambda' },
        { label: 'Lambda SnapStart', chapter: 'lambda', heading: 'Lambda SnapStart' },
        { label: 'LambdaのVPC接続', chapter: 'lambda', heading: 'VPCに接続したときの通信経路' },
        { label: 'ECS', chapter: 'ecs' },
        { label: 'Fargate', chapter: 'ecs', heading: 'タスクを動かす場所を選ぶ' },
        { label: 'ECS Anywhere', chapter: 'ecs', heading: 'ECS Anywhereで自社のサーバーでタスクを動かす' },
        { label: 'ECR', chapter: 'ecr' },
        { label: 'EKS', chapter: 'eks' },
        { label: 'EKS Anywhere', chapter: 'eks', heading: 'EKS Anywhereで自社の環境にクラスターを作る' },
        { label: 'Elastic Beanstalk', chapter: 'elastic-beanstalk' },
        { label: 'AWS Batch', chapter: 'aws-batch' },
        { label: 'Outposts', chapter: 'compute-selection', heading: 'AWS Outpostsで自社施設にAWSのインフラを置く' },
        { label: 'Savings Plans・スポット', chapter: 'ec2', heading: '購入方式の使い分け' },
      ],
    },
    {
      label: 'ストレージ',
      items: [
        { label: 'S3', chapter: 'storage-selection' },
        { label: 'S3ストレージクラス', chapter: 'storage-selection', heading: 'S3ストレージクラス' },
        { label: 'Glacierの取り出し', chapter: 'storage-selection', heading: 'Glacierの取り出しオプション' },
        { label: 'S3 Storage Lens', chapter: 'storage-selection', heading: 'S3 Storage Lensで使用状況を分析する' },
        { label: 'S3 Replication', chapter: 'storage-selection', heading: 'S3 Replication' },
        { label: 'S3マルチリージョンアクセスポイント', chapter: 'storage-selection', heading: 'S3マルチリージョンアクセスポイント' },
        { label: 'S3 Object Lock', chapter: 'storage-selection', heading: 'S3 Object Lock' },
        { label: 'S3 Transfer Acceleration', chapter: 'storage-selection', heading: 'S3 Transfer Acceleration' },
        { label: 'EBS', chapter: 'ebs-volumes' },
        { label: 'EFS', chapter: 'efs-and-fsx', heading: 'Amazon EFS' },
        { label: 'FSx', chapter: 'efs-and-fsx', heading: 'Amazon FSx' },
        { label: 'Storage Gateway', chapter: 'storage-gateway' },
      ],
    },
    {
      label: 'データベース',
      items: [
        { label: 'RDS', chapter: 'database-selection', heading: 'Amazon RDS' },
        { label: 'Aurora', chapter: 'database-selection', heading: 'Amazon Aurora' },
        { label: 'Aurora Serverless', chapter: 'database-selection', heading: 'Aurora Serverless' },
        { label: 'RDS Proxy', chapter: 'database-selection', heading: 'RDS Proxyで接続を共有する' },
        { label: 'DynamoDB', chapter: 'database-selection', heading: 'DynamoDB' },
        { label: 'DynamoDB Streams', chapter: 'database-selection', heading: 'DynamoDB Streamsで項目の変更を記録する' },
        { label: 'DAX', chapter: 'database-selection', heading: 'DAXで読み取りを高速化する' },
        { label: 'ElastiCache', chapter: 'database-selection', heading: 'Amazon ElastiCache' },
        { label: 'Redshift', chapter: 'database-selection', heading: 'Amazon Redshift' },
        { label: 'RedshiftのゼロETL統合', chapter: 'database-selection', heading: 'ETLを作らずに取り込むゼロETL統合' },
        { label: 'DocumentDB', chapter: 'database-selection', heading: 'Amazon DocumentDB' },
        { label: 'Neptune', chapter: 'database-selection', heading: 'Amazon Neptune' },
      ],
    },
    {
      label: 'アプリケーション統合',
      items: [
        { label: 'SQS', chapter: 'decoupled-architecture', heading: 'SQSの標準キューとFIFOキュー' },
        { label: 'SQSの可視性タイムアウト', chapter: 'decoupled-architecture', heading: 'SQSの可視性タイムアウトを決める' },
        { label: 'SNS', chapter: 'decoupled-architecture', heading: 'Amazon SNS' },
        { label: 'EventBridge', chapter: 'monitoring-and-cloudwatch', heading: 'Amazon EventBridge' },
        { label: 'EventBridge Scheduler', chapter: 'monitoring-and-cloudwatch', heading: 'EventBridge Scheduler' },
        { label: 'Step Functions', chapter: 'decoupled-architecture', heading: 'Step Functionsで処理手順を見える化する' },
        { label: 'API Gateway', chapter: 'decoupled-architecture', heading: 'Amazon API GatewayでAPIの入口を分離する' },
        { label: 'Lambdaオーソライザー', chapter: 'decoupled-architecture', heading: 'Lambdaオーソライザー' },
      ],
    },
    {
      label: '分析',
      items: [
        { label: 'Kinesis Data Streams', chapter: 'data-ingestion-and-analytics', heading: 'Kinesis Data Streams' },
        { label: 'Data Firehose', chapter: 'data-ingestion-and-analytics', heading: 'Amazon Data Firehose' },
        { label: 'MSK', chapter: 'data-ingestion-and-analytics', heading: 'Amazon MSK' },
        { label: 'Athena', chapter: 'data-ingestion-and-analytics', heading: 'AthenaはS3スキャン量がコストに直結する' },
        { label: 'Glue', chapter: 'data-ingestion-and-analytics', heading: 'GlueでカタログとETLを管理する' },
        { label: 'Lake Formation', chapter: 'data-ingestion-and-analytics', heading: 'Lake Formationでデータレイクを保護する' },
        { label: 'EMR', chapter: 'data-ingestion-and-analytics', heading: 'Amazon EMRで分散処理する' },
        { label: 'EMRのインスタンスフリート', chapter: 'data-ingestion-and-analytics', heading: 'EMRのインスタンスフリート' },
        { label: 'QuickSight', chapter: 'data-ingestion-and-analytics', heading: 'QuickSightで可視化する' },
        { label: 'OpenSearch Service', chapter: 'data-ingestion-and-analytics', heading: 'Amazon OpenSearch Service' },
      ],
    },
    {
      label: '機械学習',
      items: [
        { label: '機械学習のサービスの選び方', chapter: 'machine-learning-services' },
        { label: 'Transcribe', chapter: 'machine-learning-services', heading: 'Amazon Transcribe' },
        { label: 'Polly', chapter: 'machine-learning-services', heading: 'Amazon Polly' },
        { label: 'Translate', chapter: 'machine-learning-services', heading: 'Amazon Translate' },
        { label: 'Comprehend', chapter: 'machine-learning-services', heading: 'Amazon Comprehend' },
        { label: 'Lex', chapter: 'machine-learning-services', heading: 'Amazon Lex' },
        { label: 'Rekognition', chapter: 'machine-learning-services', heading: 'Amazon Rekognition' },
        { label: 'Textract', chapter: 'machine-learning-services', heading: 'Amazon Textract' },
        { label: 'SageMaker AI', chapter: 'machine-learning-services', heading: 'Amazon SageMaker AI' },
      ],
    },
    {
      label: 'セキュリティ',
      items: [
        { label: 'WAF', chapter: 'application-security', heading: 'AWS WAFを使う場面' },
        { label: 'Shield', chapter: 'application-security', heading: 'AWS Shieldを使う場面' },
        { label: 'Firewall Manager', chapter: 'application-security', heading: 'AWS Firewall Manager' },
        { label: 'Network Firewall', chapter: 'application-security', heading: 'AWS Network Firewall' },
        { label: 'GuardDuty', chapter: 'application-security', heading: 'Amazon GuardDutyで脅威を検知する' },
        { label: 'Macie', chapter: 'application-security', heading: 'Amazon Macieで機密データを検出する' },
        { label: 'Inspector', chapter: 'application-security', heading: 'Amazon Inspectorで脆弱性を検出する' },
        { label: 'Security Hub', chapter: 'application-security', heading: 'Security Hubで検出結果を集約する' },
        { label: 'Cognito', chapter: 'application-security', heading: 'Cognitoを使う場面' },
        { label: 'Cognitoのアダプティブ認証', chapter: 'application-security', heading: 'Cognitoのアダプティブ認証' },
        { label: 'KMS', chapter: 'data-security', heading: 'KMSの判断軸' },
        { label: 'CloudHSM', chapter: 'data-security', heading: 'CloudHSMは専用のHSMで鍵を管理する' },
        { label: 'S3の暗号化（SSE-S3・SSE-KMS・SSE-C）', chapter: 'data-security', heading: 'S3のサーバー側暗号化' },
        { label: 'Secrets Manager', chapter: 'application-security', heading: 'Secrets Manager' },
        { label: 'Parameter Store', chapter: 'application-security', heading: 'Systems Manager Parameter Store' },
        { label: 'AWS Artifact', chapter: 'data-security', heading: 'AWS Artifact' },
        { label: 'ACM', chapter: 'application-security', heading: 'ACMでTLS証明書を管理する' },
      ],
    },
    {
      label: '管理',
      items: [
        { label: 'CloudWatch', chapter: 'monitoring-and-cloudwatch' },
        { label: 'CloudWatch Logs', chapter: 'monitoring-and-cloudwatch', heading: 'CloudWatch Logs' },
        { label: 'Container Insights', chapter: 'monitoring-and-cloudwatch', heading: 'Container Insightsでコンテナを監視する' },
        { label: 'CloudTrail', chapter: 'monitoring-and-cloudwatch', heading: 'AWS CloudTrailでAPI操作を記録する' },
        { label: 'AWS Config', chapter: 'monitoring-and-cloudwatch', heading: 'AWS Configで設定の履歴と準拠を確認する' },
        { label: 'X-Ray', chapter: 'monitoring-and-cloudwatch', heading: 'AWS X-Rayで分散トレーシングする' },
        { label: 'CloudFormation', chapter: 'infrastructure-as-code-and-operations' },
        { label: 'CDK', chapter: 'infrastructure-as-code-and-operations', heading: 'AWS CDKとの違い' },
        { label: 'Systems Manager Automation', chapter: 'infrastructure-as-code-and-operations', heading: 'Systems Manager Automationで運用作業を自動化する' },
        { label: 'Cost Explorer', chapter: 'cost-explorer-and-budgets', heading: 'AWS Cost Explorer' },
        { label: 'Budgets', chapter: 'cost-explorer-and-budgets', heading: 'AWS Budgets' },
        { label: 'Compute Optimizer', chapter: 'cost-explorer-and-budgets', heading: 'AWS Compute Optimizerでサイズを見直す' },
      ],
    },
    {
      label: 'バックアップ・災害対策',
      items: [
        { label: 'AWS Backup', chapter: 'data-security', heading: 'AWS Backupで複数サービスを一元管理する' },
        { label: 'コンプライアンスモード', chapter: 'data-security', heading: 'コンプライアンスモードとガバナンスモード' },
        { label: 'ポイントインタイムリカバリ', chapter: 'disaster-recovery', heading: 'ポイントインタイムリカバリ' },
        { label: '災害対策（RTO・RPO）', chapter: 'disaster-recovery' },
        { label: 'Elastic Disaster Recovery', chapter: 'disaster-recovery', heading: 'AWS Elastic Disaster Recoveryでサーバーを復旧する' },
      ],
    },
    {
      label: '移行と転送',
      items: [
        { label: 'DataSync', chapter: 'migration-and-transfer', heading: 'AWS DataSync' },
        { label: 'Transfer Family', chapter: 'migration-and-transfer', heading: 'AWS Transfer Family' },
        { label: 'MGN', chapter: 'migration-and-transfer', heading: 'AWS Transform MGN' },
        { label: 'DMS', chapter: 'migration-and-transfer', heading: 'AWS DMS' },
        { label: 'Snow Family', chapter: 'migration-and-transfer', heading: 'Snow Family' },
      ],
    },
    {
      label: '付録',
      items: [
        { label: 'サービス別リンク集', chapter: 'aws-service-link-cheatsheet' },
      ],
    },
  ],
};

/**
 * 検索結果に出す章の短い名前（本のslug → 章のslug → 名前）。ページの見出しと <title> は変えない。
 * サービスの章はサービス名だけにする。検索中はグループ見出しが出ないので、名前だけで章が分かるようにする。
 */
const CHAPTER_NAV_TITLES: Record<string, Record<string, string>> = {
  'aws-saa-c03': {
    'exam-and-design-overview': '試験範囲と申し込み',
    'iam-and-least-privilege': 'IAMと最小権限',
    'iam-policy-types-and-evaluation': 'IAMポリシー',
    'multi-account-and-federation': 'Organizations・SCP',
    'vpc-network-security': 'VPC・Security Group・NACL',
    'application-security': 'WAF・Shield・Cognito・GuardDuty',
    'data-security': 'KMS・データ保護',
    'machine-learning-services': '機械学習（Rekognition・Pollyなど）',
    'monitoring-and-cloudwatch': 'CloudWatch',
    'decoupled-architecture': 'SQS・SNS・Step Functions',
    'scalability-and-ha': 'ELB・Auto Scaling',
    'disaster-recovery': '災害対策（Backup・DRS）',
    'storage-selection': 'S3',
    'ebs-volumes': 'EBS',
    'efs-and-fsx': 'EFS・FSx',
    'storage-gateway': 'Storage Gateway',
    'compute-selection': 'コンピューティングの選び方',
    ec2: 'EC2',
    lambda: 'Lambda',
    ecs: 'ECS・Fargate',
    ecr: 'ECR',
    eks: 'EKS',
    'elastic-beanstalk': 'Elastic Beanstalk',
    'aws-batch': 'AWS Batch',
    'database-selection': 'RDS・Aurora・DynamoDB',
    'migration-and-transfer': 'DataSync・DMS・Snowball',
    'route-53': 'Route 53',
    'network-performance': 'CloudFront・Global Accelerator',
    'data-ingestion-and-analytics': 'Kinesis・Glue・Athena',
    'infrastructure-as-code-and-operations': 'CloudFormation・CDK',
    'cost-explorer-and-budgets': 'Cost Explorer・Budgets',
    'aws-service-link-cheatsheet': 'サービス別リンク集',
  },
};

export function getChapterNavTitle(bookSlug: string, chapterSlug: string): string | undefined {
  return CHAPTER_NAV_TITLES[bookSlug]?.[chapterSlug];
}
