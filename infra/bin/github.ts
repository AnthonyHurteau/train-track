// The one-time GitHub deploy stack, kept out of `bin/app.ts` so it synthesizes without the build outputs.
// `pnpm --filter infra deploy:github` (with your own AWS credentials).
import { App } from 'aws-cdk-lib'
import { GitHubDeployStack } from '../lib/github-deploy-stack.js'

const app = new App()
new GitHubDeployStack(app, 'TrainTrackGitHub', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' },
  repo: app.node.tryGetContext('repo') ?? 'AnthonyHurteau/train-track',
  // an account that already has GitHub's OIDC provider: `-c oidcProviderArn=arn:aws:iam::…:oidc-provider/token.actions.githubusercontent.com`
  existingProviderArn: app.node.tryGetContext('oidcProviderArn'),
})
