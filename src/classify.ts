import type { Category } from "./types.js";

const PATTERNS: Array<[Category, RegExp[]]> = [
  [
    "generated",
    [
      /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum|uv\.lock)$/,
      /(^|\/)(dist|build|out|coverage|vendor|node_modules|\.next|\.nuxt|generated|__generated__)\//,
      /\.(min\.(js|css)|map|snap|pb\.go)$/,
      /(^|\/)__snapshots__\//,
      /\.(generated|gen)\.[a-z]+$/,
      /_pb2\.py$/,
    ],
  ],
  [
    "tests",
    [
      /(^|\/)(__tests__|__mocks__|tests?|specs?|e2e|cypress|playwright)\//i,
      /\.(test|spec|e2e)\.[cm]?[jt]sx?$/,
      /_test\.(go|py)$/,
      /(^|\/)test_[^/]+\.py$/,
    ],
  ],
  [
    "docs",
    [/\.(md|mdx|rst|adoc|txt)$/i, /(^|\/)docs?\//i, /(^|\/)(LICENSE|CHANGELOG|AUTHORS|NOTICE)(\.|$)/i],
  ],
  [
    "deps",
    [
      /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|setup\.py|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?)$/,
    ],
  ],
  [
    "config",
    [
      /(^|\/)\.env(\.|$)/,
      /(^|\/)(Dockerfile|docker-compose[^/]*\.ya?ml|compose\.ya?ml|Procfile|vercel\.json|netlify\.toml|fly\.toml|nginx\.conf|serverless\.ya?ml|app\.ya?ml)$/i,
      /(^|\/)\.github\/workflows\//,
      /(^|\/)\.gitlab-ci\.yml$/,
      /\.(tf|tfvars)$/,
      /(^|\/)(k8s|kubernetes|helm|charts|deploy|deployment|infra|terraform)\//i,
      /(^|\/)(tsconfig[^/]*\.json|vite\.config\.\w+|webpack\.config\.\w+|next\.config\.\w+|nuxt\.config\.\w+|babel\.config\.\w+|\.babelrc|\.npmrc|\.nvmrc|turbo\.json|nx\.json)$/,
    ],
  ],
  [
    "security",
    [/(auth|login|logout|session|token|jwt|oauth|saml|sso|password|passwd|crypto|secret|permission|rbac|acl|guard|polic(y|ies)|csrf|cors|security|sanitiz)/i],
  ],
  [
    "data",
    [
      /(^|\/)(migrations?|migrate|seeds?|db|database)\//i,
      /\.sql$/i,
      /(^|\/)schema\.prisma$/,
      /(^|\/)(models?|entities|schemas?)\//i,
    ],
  ],
  [
    "api",
    [/(^|\/)(routes?|controllers?|handlers?|api|endpoints?|resolvers?|graphql)\//i, /\.(graphql|gql)$/, /(openapi|swagger)[^/]*\.(ya?ml|json)$/i],
  ],
];

/** Classify a repository path. The first matching category wins. */
export function classify(path: string): Category {
  const normalized = path.replace(/\\/g, "/");
  for (const [category, patterns] of PATTERNS) {
    if (patterns.some((re) => re.test(normalized))) return category;
  }
  return "source";
}
