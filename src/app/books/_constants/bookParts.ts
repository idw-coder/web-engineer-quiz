/**
 * 章が多い本の目次（サイドバー）に出すグループ見出し。
 * `from` 以上の order を持つ章が、次のグループの `from` までそのグループに入る。
 * 章の order とURLは変えずに、目次の見た目だけをまとめるために使う。
 */
export const BOOK_PARTS: Record<string, readonly { from: number; label: string }[]> = {
  'aws-saa-c03': [
    { from: 1, label: 'はじめに' },
    { from: 2, label: 'IAMとアカウント' },
    { from: 4, label: 'セキュリティ' },
    { from: 7, label: '監視' },
    { from: 8, label: '設計パターン' },
    { from: 11, label: 'ストレージ' },
    { from: 12, label: 'コンピューティング' },
    { from: 13, label: 'データベースと移行' },
    { from: 14, label: 'ネットワーク性能' },
    { from: 15, label: 'データ分析' },
    { from: 16, label: 'コスト最適化' },
    { from: 20, label: '運用とIaC' },
    { from: 21, label: '付録' },
  ],
};

export function getBookPartLabel(bookSlug: string, order: number): string | undefined {
  const parts = BOOK_PARTS[bookSlug];
  if (!parts) return undefined;
  let label: string | undefined;
  for (const part of parts) {
    if (order >= part.from) label = part.label;
  }
  return label;
}

/**
 * 目次だけに出す章の名前（本のslug → 章のslug → 名前）。ページの見出しと <title> は変えない。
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
    'monitoring-and-cloudwatch': 'CloudWatch',
    'decoupled-architecture': 'SQS・SNS・Step Functions',
    'scalability-and-ha': 'ELB・Auto Scaling',
    'disaster-recovery': '災害対策（RTO・RPO）',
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
    'network-performance': 'CloudFront・Route 53',
    'data-ingestion-and-analytics': 'Kinesis・Glue・Athena',
    'cost-optimized-storage': 'ストレージのコスト',
    'cost-optimized-compute': 'コンピューティングのコスト',
    'cost-optimized-database': 'データベースのコスト',
    'cost-optimized-network-and-checklist': 'ネットワークのコスト',
    'infrastructure-as-code-and-operations': 'CloudFormation・CDK',
    'ci-cd-and-codebuild': 'CodeBuild',
    'aws-service-link-cheatsheet': 'サービス別リンク集',
  },
};

export function getChapterNavTitle(bookSlug: string, chapterSlug: string): string | undefined {
  return CHAPTER_NAV_TITLES[bookSlug]?.[chapterSlug];
}

/**
 * 目次に出す短い題名と、残りの部分に分ける。
 * 「〜 — 〜」は「 — 」の前まで、「〜とは？〜」は「？」までを短い題名にする。
 */
export function splitChapterTitle(title: string): { short: string; rest: string } {
  const dash = title.indexOf(' — ');
  if (dash > 0) return { short: title.slice(0, dash), rest: title.slice(dash) };
  const q = title.indexOf('？');
  if (q > 0 && q < title.length - 1) return { short: title.slice(0, q + 1), rest: title.slice(q + 1) };
  return { short: title, rest: '' };
}
